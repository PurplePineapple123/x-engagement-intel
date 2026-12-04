import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { q } from "./db";
import { env, gates } from "./config";
import { assertWithinBudget, recordCall } from "./costs";
import { readCompanySite } from "./enrichment";
import { demoAiOn, demoAsker } from "./demo-ai";
import type { Business } from "./data";
import { ICP_FIELDS, sameValue, type IcpFields, type IcpKey, type IcpProposal } from "./icp-fields";

/**
 * Claude as an ICP editor. Three ways in, one output: a proposal of field changes the person
 * accepts or rejects in the Business & ICP form. Nothing here saves anything.
 *  - edit: a plain-language change ("weight mobile apps higher", "exclude agencies")
 *  - recalibrate: learn from the person's Qualified / Maybe / Not a fit reviews
 *  - website: draft everything from the company's own site
 */

const KEYS = ICP_FIELDS.map((f) => f.key) as [IcpKey, ...IcpKey[]];

const ProposalSchema = z.object({
  summary: z.string(),
  changes: z.array(z.object({ field: z.enum(KEYS), value: z.string(), why: z.string() })),
});
type Parsed = z.infer<typeof ProposalSchema>;

/** One Claude call; swappable in tests. */
export type Asker = (args: { system: string; user: string }) => Promise<{ parsed: Parsed; costUsd: number; model: string }>;

const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const claudeAsker: Asker = async ({ system, user }) => {
  const client = new Anthropic();
  const model = env.scoringModel();
  const response = await client.messages.parse({
    model,
    max_tokens: 8000,
    output_config: { effort: "medium", format: zodOutputFormat(ProposalSchema) },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");
  if (!response.parsed_output) throw new Error("The AI returned no usable proposal. Try rephrasing.");
  const [inp, out] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  const costUsd = response.usage.input_tokens * (inp / 1e6) + response.usage.output_tokens * (out / 1e6);
  return { parsed: response.parsed_output, costUsd, model };
};

let askerOverride: Asker | null = null;
export function setIcpAskerForTests(a: Asker | null) {
  askerOverride = a;
}

/** Worst case for one proposal call, checked against the budget before it runs. */
export const PROPOSAL_ESTIMATE_USD = 0.08;

export function fieldsOf(b: Pick<Business, IcpKey | "industries" | "buyer_roles" | "secondary_relationships">): IcpFields {
  const text = (v: string | string[] | null) => (Array.isArray(v) ? v.join("\n") : (v ?? ""));
  return Object.fromEntries(KEYS.map((k) => [k, text(b[k] as string | string[] | null)])) as IcpFields;
}

const FORMAT = `Fields (lists are one item per line):
- product_description: what the company sells, 1-2 sentences.
- icp: the ideal customer in prose, including size or revenue signals and what counts as evidence.
- industries, buyer_roles, secondary_relationships: lists. Secondary relationships are partners, investors and agencies worth knowing, not buyers.
- exclusions: who is never a fit, in prose (pure consumers, students, job seekers, etc). Don't name competitor companies here: they are tracked separately and excluded automatically. A generic line such as "people working at competing products" is fine.
- enrich_rules: one rule per line, "condition => points" (0-10, higher means a stronger fit signal) or "condition => discard". These are checked against a lead's website.
- enrich_keywords: comma separated words that signal fit when they appear in a lead's own posts.`;

const SYSTEM = `You maintain the ideal customer profile (ICP) that an AI uses to sort people who engaged with a founder's X posts into qualified, maybe and not a fit. Another model reads these fields verbatim, so write them as clear instructions about who is and is not a fit.

${FORMAT}

Return only the fields that should change, each with its complete new value (not a fragment). Keep the founder's wording wherever it still holds; change the least you need to. Never invent facts about the company. "summary" is one or two plain sentences saying what you changed and why. "why" is one short line per field.`;

const configJson = (f: IcpFields, b: Pick<Business, "name" | "website">) =>
  JSON.stringify({ company: b.name, website: b.website, ...f }, null, 1);

async function ask(source: IcpProposal["source"], current: IcpFields, system: string, user: string): Promise<IcpProposal> {
  const asker = askerOverride ?? (gates.autoQualification() ? claudeAsker : demoAiOn() ? demoAsker : null);
  if (!asker) throw new Error("AI is off. Set AI_SCORING=on and ANTHROPIC_API_KEY.");
  if (asker === claudeAsker) await assertWithinBudget(PROPOSAL_ESTIMATE_USD);
  const { parsed, costUsd, model } = await asker({ system, user });
  await recordCall({ platform: "anthropic", mode: asker === claudeAsker ? "live" : "synthetic", endpoint: `POST /v1/messages (${model})`, status: 200, usage: {}, costUsd, note: `ICP ${source}` });
  const byLine = new Map<IcpKey, boolean>(ICP_FIELDS.map((f) => [f.key, f.list]));
  // Drop no-op changes and duplicates so the diff only shows real edits.
  const seen = new Set<IcpKey>();
  const changes = parsed.changes.filter((c) => {
    if (seen.has(c.field) || sameValue(current[c.field], c.value, byLine.get(c.field)!)) return false;
    seen.add(c.field);
    return true;
  });
  return { source, summary: parsed.summary, changes, costUsd };
}

/** A plain-language change, applied to the fields as they are in the form right now (saved or not). */
export async function proposeEdit(b: Pick<Business, "name" | "website">, current: IcpFields, instruction: string) {
  const text = instruction.trim().slice(0, 2000);
  if (!text) throw new Error("Describe the change you want.");
  return ask("edit", current, SYSTEM, `Current ICP:\n${configJson(current, b)}\n\nThe founder asks: ${text}`);
}

interface ReviewRow {
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  verdict: string;
  user_verdict: string;
  reason: string | null;
  wrote: string | null;
}

/** Learns from the person's reviews: where they overruled the AI, and (as context) where they agreed. */
export async function proposeRecalibration(b: Business, owner: string, current: IcpFields) {
  const rows = await q<ReviewRow>(
    `SELECT a.username, a.name, a.bio, a.website, s.verdict, s.user_verdict, s.reason,
       (SELECT string_agg(e.content, ' | ') FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $2
         WHERE e.account_id = a.id AND e.content IS NOT NULL) AS wrote
     FROM ai_scores s JOIN accounts a ON a.id = s.account_id
     WHERE s.business_id = $1 AND s.user_verdict IS NOT NULL
     ORDER BY (s.verdict <> s.user_verdict) DESC, s.feedback_at DESC LIMIT 80`,
    [b.id, owner],
  );
  if (!rows.length) throw new Error("Mark a few leads Qualified, Maybe or Not a fit first; recalibrating learns from those reviews.");
  const overruled = rows.filter((r) => r.verdict !== r.user_verdict);
  if (!overruled.length) throw new Error(`The AI already agrees with all ${rows.length} of your reviews. Nothing to recalibrate.`);
  const line = (r: ReviewRow) =>
    JSON.stringify({
      handle: `@${r.username}`,
      name: r.name,
      bio: r.bio,
      website: r.website,
      wrote: r.wrote?.slice(0, 400) || undefined,
      ai_said: r.verdict,
      ai_reason: r.reason,
      founder_said: r.user_verdict,
    });
  const agreed = rows.filter((r) => r.verdict === r.user_verdict).slice(0, 30);
  const user = `Current ICP:\n${configJson(current, b)}

The founder overruled the AI on these ${overruled.length} people:
${overruled.map(line).join("\n")}

${agreed.length ? `They agreed with the AI on these (keep them working):\n${agreed.map(line).join("\n")}` : ""}

Find the patterns behind the overrules (a kind of company, role, size signal or exclusion the ICP gets wrong) and propose ICP edits that would make the AI agree with the founder on similar people in future. Generalise: do not name individual people or handles in the ICP, and do not chase a single odd case. If an overrule is explained by the scoring being too strict or too loose about evidence, say so in the ICP text. In the summary, name the patterns you found and how many overrules each explains.`;
  return ask("recalibrate", current, SYSTEM, user);
}

/** Drafts every field from the company's own website. */
export async function proposeFromWebsite(b: Pick<Business, "name" | "website">, current: IcpFields) {
  const url = b.website?.trim();
  if (!url) throw new Error("Add the company website first.");
  const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  const site = await readCompanySite(full);
  const user = `Company: ${b.name || "(unnamed)"}, website ${full}.

Current fields (may be empty or a placeholder):\n${configJson(current, b)}

Website content (markdown, truncated):
${site.markdown.slice(0, 15000)}

Draft the ICP from the website: who buys this product, which industries, which roles sign off, who is a partner or investor rather than a buyer, who to exclude (without naming competitor companies), 4-8 enrichment rules and 6-10 keywords. Where the site gives no evidence, keep it general rather than guessing. Fill every field that is empty; for fields that already have content, only change them where the website clearly shows they are wrong or missing something.`;
  return ask("website", current, SYSTEM, user);
}
