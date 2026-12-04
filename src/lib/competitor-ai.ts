import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { one, q } from "./db";
import { env, gates } from "./config";
import { assertWithinBudget, recordCall } from "./costs";
import { readCompanySite } from "./enrichment";
import { demoAiOn } from "./demo-ai";
import { activeBusiness, dataMode, source, type DataMode } from "./data";
import { requireUser } from "./session";
import { bioHandles } from "./web";
import { X_PRICING } from "./platforms/x/pricing";

/**
 * Finds a business's competitors and their X accounts (brand + founders) from its website and the
 * founder's X bio, so the first run can offer them for tracking. Claude searches the web to get the
 * handles right, then each handle is looked up on X so the person sees the real account (avatar,
 * name, followers) before tracking it. Lookups that find nothing are dropped. Nothing is tracked here.
 */

/** Handles looked up on X per run: each found account is one user read. */
export const MAX_LOOKUPS = 8;
/** Worst case for the Claude call with up to three web searches. */
export const FIND_CLAUDE_USD = 0.15;
const SEARCH_USD = 0.01;
const SITE_READ_USD = () => (gates.enrichment() ? Number(process.env.FIRECRAWL_USD_PER_PAGE ?? "0.005") : 0);
const lookupsLive = () => gates.liveEngagement();

export async function competitorEstimate() {
  const mode = await dataMode();
  return FIND_CLAUDE_USD + SITE_READ_USD() + (mode === "live" && lookupsLive() ? MAX_LOOKUPS * X_PRICING.userRead : 0);
}

const Found = z.object({
  competitors: z
    .array(
      z.object({
        company: z.string(),
        website: z.string().nullable().optional(),
        why: z.string().nullable().optional(),
        accounts: z.array(z.object({ handle: z.string(), role: z.string().nullable().optional() })).default([]),
      }),
    )
    .default([]),
});
export type FoundCompetitors = z.infer<typeof Found>;

/** One Claude call; swappable in tests. */
export type CompetitorAsker = (args: { system: string; user: string }) => Promise<{ found: FoundCompetitors; costUsd: number; model: string }>;

const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** The last ```json block (or bare object) in Claude's answer. */
export function parseFound(text: string): FoundCompetitors {
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
  const candidates = fenced.length ? fenced.reverse() : [text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)];
  for (const c of candidates) {
    try {
      return Found.parse(JSON.parse(c));
    } catch {
      // try the next one
    }
  }
  throw new Error("The AI's competitor list couldn't be read. Try again.");
}

const claudeAsker: CompetitorAsker = async ({ system, user }) => {
  const client = new Anthropic();
  const model = env.scoringModel();
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: user }];
  const [inp, out] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  let costUsd = 0;
  let text = "";
  // Web search can pause a long turn; resume it a couple of times at most.
  for (let i = 0; i < 3; i++) {
    const r = await client.messages.create({
      model,
      max_tokens: 16000,
      output_config: { effort: "low" },
      system,
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }],
      messages,
    });
    const u = r.usage;
    costUsd +=
      (u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1) * (inp / 1e6) +
      u.output_tokens * (out / 1e6) +
      (u.server_tool_use?.web_search_requests ?? 0) * SEARCH_USD;
    if (r.stop_reason === "refusal") throw new Error("Claude declined this request.");
    text += r.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    if (r.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: r.content });
  }
  return { found: parseFound(text), costUsd, model };
};

/** AI_DEMO=on: a canned answer for the sample business (Fieldnote), so the screen can be clicked through offline. */
const demoAsker: CompetitorAsker = async () => ({
  model: "demo",
  costUsd: 0,
  found: {
    competitors: [
      { company: "Otter.ai", website: "otter.ai", why: "AI meeting notes and transcripts for teams.", accounts: [{ handle: "otter_ai", role: "brand" }, { handle: "samliang", role: "founder" }] },
      { company: "Grain", website: "grain.com", why: "Records customer calls and pulls highlights for product and sales.", accounts: [{ handle: "grainhq", role: "brand" }] },
      { company: "Dovetail", website: "dovetail.com", why: "Customer research repository that turns interviews into insights.", accounts: [{ handle: "dovetailapp", role: "brand" }, { handle: "bfrancis", role: "founder" }] },
      { company: "Fathom", website: "fathom.video", why: "Free AI notetaker for Zoom and Meet calls.", accounts: [{ handle: "fathomvideo", role: "brand" }] },
    ],
  },
});

let askerOverride: CompetitorAsker | null = null;
export function setCompetitorAskerForTests(a: CompetitorAsker | null) {
  askerOverride = a;
}
export const competitorFinderOn = () => Boolean(askerOverride) || gates.autoQualification() || demoAiOn();

const SYSTEM = `You find a startup's direct competitors and their accounts on X (Twitter), so the founder can watch who engages with those accounts' posts and find buyers interested in the category.

Return 3 to 6 competitors: companies selling a similar product to the same buyers. Prefer the ones with an active X presence. Skip giant platforms that only overlap a little (e.g. Google, Microsoft) unless they are the obvious alternative buyers compare against.

For each competitor give its brand account and, when well known, its founders' or CEO's personal accounts (at most 2 accounts per competitor). Use web search to confirm handles: a handle you are not sure of is worse than none, so leave it out rather than guess.

Finish with only a JSON block in this shape:
\`\`\`json
{"competitors":[{"company":"Acme","website":"acme.com","why":"one short line on how it competes","accounts":[{"handle":"acmehq","role":"brand"},{"handle":"janedoe","role":"founder"}]}]}
\`\`\`
Handles have no @. role is "brand" or "founder".`;

const cleanHandle = (h: string) => h.trim().replace(/^@/, "").replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, "").split(/[/?#\s]/)[0];

export interface CompetitorSuggestion {
  id: number;
  company: string;
  company_website: string | null;
  why: string | null;
  username: string;
  role: string | null;
  name: string | null;
  bio: string | null;
  avatar_url: string | null;
  followers: number | null;
  verified: number;
  /** Already tracked (matched by handle). */
  tracked: boolean;
}

export async function listSuggestions(businessId?: number, mode?: DataMode): Promise<CompetitorSuggestion[]> {
  const owner = (await requireUser()).id;
  const biz = businessId ?? (await activeBusiness()).id;
  const rows = await q<Omit<CompetitorSuggestion, "tracked"> & { tracked: number }>(
    `SELECT s.id, s.company, s.company_website, s.why, s.username, s.role, s.name, s.bio, s.avatar_url, s.followers, s.verified,
       (EXISTS (SELECT 1 FROM competitors c WHERE c.owner_id = s.owner_id AND c.source = s.source AND LOWER(c.username) = LOWER(s.username)))::int AS tracked
     FROM competitor_suggestions s
     WHERE s.owner_id = $1 AND s.business_id = $2 AND s.source = $3 AND s.dismissed = 0
     ORDER BY s.id`,
    [owner, biz, mode ?? (await dataMode())],
  );
  return rows.map((r) => ({ ...r, tracked: Boolean(r.tracked) }));
}

/**
 * Asks Claude for competitors, looks each handle up on X, and stores what was found as suggestions
 * for the active business (replacing earlier untracked ones). Returns the new list and what it cost.
 */
export async function findCompetitors(input?: { name?: string; website?: string }): Promise<{ suggestions: CompetitorSuggestion[]; costUsd: number; dropped: number }> {
  const user = await requireUser();
  const biz = await activeBusiness();
  const mode = await dataMode();
  const name = input?.name?.trim() || biz.name;
  const website = input?.website?.trim() || biz.website;
  if (!website && (!name || name === "My business")) throw new Error("Add your company website first.");
  const asker = askerOverride ?? (gates.autoQualification() ? claudeAsker : demoAiOn() ? demoAsker : null);
  if (!asker) throw new Error("AI is off, so competitors can't be suggested. Add them on the Competitors page.");
  const live = mode === "live";
  if (asker === claudeAsker) await assertWithinBudget(await competitorEstimate());

  let siteText = "";
  let costUsd = 0;
  if (website && asker === claudeAsker) {
    try {
      const site = await readCompanySite(/^https?:\/\//i.test(website) ? website : `https://${website}`);
      siteText = site.markdown.slice(0, 8000);
      costUsd += site.costUsd;
    } catch {
      // The search alone still works without the homepage.
    }
  }
  const prompt = `Company: ${name}${website ? `, website ${website}` : ""}.
${biz.product_description ? `What it sells: ${biz.product_description}\n` : ""}${biz.icp ? `Who buys it: ${biz.icp}\n` : ""}${user.x_bio ? `Founder's X bio (@${user.username}): ${user.x_bio}\n` : `Founder's X handle: @${user.username}\n`}${siteText ? `\nHomepage (markdown, truncated):\n${siteText}\n` : ""}
Find this company's direct competitors and their X accounts.`;
  const { found, costUsd: aiUsd, model } = await asker({ system: SYSTEM, user: prompt });
  costUsd += aiUsd;
  await recordCall({ platform: "anthropic", mode: asker === claudeAsker ? "live" : "synthetic", endpoint: `POST /v1/messages (${model})`, status: 200, usage: {}, costUsd: aiUsd, note: "competitor suggestions" });

  // Which handles to look up: not the founder, not already tracked, no repeats, capped.
  const tracked = new Set(
    (await q<{ username: string }>("SELECT username FROM competitors WHERE owner_id = $1 AND source = $2", [user.id, mode])).map((r) => r.username.toLowerCase()),
  );
  const seen = new Set<string>([user.username.toLowerCase()]);
  const wanted: { company: string; website: string | null; why: string | null; handle: string; role: string | null }[] = [];
  for (const c of found.competitors.slice(0, 6)) {
    for (const a of c.accounts.slice(0, 2)) {
      const h = cleanHandle(a.handle);
      if (!/^[A-Za-z0-9_]{1,15}$/.test(h) || seen.has(h.toLowerCase())) continue;
      seen.add(h.toLowerCase());
      wanted.push({ company: c.company.trim().slice(0, 120), website: c.website?.trim() || null, why: c.why?.trim().slice(0, 300) || null, handle: h, role: a.role === "founder" ? "founder" : "brand" });
    }
  }
  const toLook = wanted.filter((w) => !tracked.has(w.handle.toLowerCase())).slice(0, MAX_LOOKUPS);

  // Look each up on X so the person sees the real account. In live mode with lookups off, keep them unchecked.
  const s = live && !lookupsLive() ? null : await source();
  const looked = await Promise.all(
    toLook.map(async (w) => {
      if (!s) return { w, p: null, checked: false };
      try {
        return { w, p: await s.userByUsername(w.handle), checked: true };
      } catch {
        return { w, p: null, checked: false };
      }
    }),
  );
  if (s && live) costUsd += looked.filter((l) => l.p).length * X_PRICING.userRead;
  const keep = looked.filter((l) => (l.checked ? l.p && !l.p.protected : true));

  await q("DELETE FROM competitor_suggestions WHERE owner_id = $1 AND business_id = $2 AND source = $3", [user.id, biz.id, mode]);
  for (const { w, p } of keep) {
    await q(
      `INSERT INTO competitor_suggestions (owner_id, business_id, company, company_website, why, username, role, platform_user_id, name, bio, avatar_url, followers, verified, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (owner_id, business_id, username, source) DO NOTHING`,
      [user.id, biz.id, w.company, w.website, w.why, p?.username ?? w.handle, w.role, p?.platformUserId ?? null, p?.name ?? null, p?.bio ?? null, p?.avatarUrl ?? null, p?.followers ?? null, p ? 1 : 0, mode],
    );
  }
  return { suggestions: await listSuggestions(biz.id, mode), costUsd, dropped: looked.length - keep.length };
}

/**
 * Tracks the chosen suggestions as competitors. Looked-up profiles are saved as they are (no new X call);
 * posts aren't loaded here, so tracking costs nothing. Company names can be edited before tracking.
 */
export async function trackSuggestions(picks: { id: number; company?: string }[]): Promise<number> {
  const user = await requireUser();
  const mode = await dataMode();
  let added = 0;
  for (const pick of picks.slice(0, 20)) {
    const s = (
      await q<{ username: string; platform_user_id: string | null; name: string | null; bio: string | null; avatar_url: string | null; followers: number | null; company: string }>(
        "SELECT username, platform_user_id, name, bio, avatar_url, followers, company FROM competitor_suggestions WHERE id = $1 AND owner_id = $2 AND source = $3",
        [pick.id, user.id, mode],
      )
    )[0];
    if (!s) continue;
    let prof = s.platform_user_id ? { platformUserId: s.platform_user_id, username: s.username, name: s.name, bio: s.bio, avatarUrl: s.avatar_url, followers: s.followers } : null;
    // Not checked when suggested (lookups were off): look it up now, the same way Add does.
    if (!prof) {
      const p = await (await source()).userByUsername(s.username);
      if (!p || p.protected) continue;
      prof = { platformUserId: p.platformUserId, username: p.username, name: p.name, bio: p.bio, avatarUrl: p.avatarUrl, followers: p.followers };
    }
    const company = (pick.company ?? s.company).trim().slice(0, 120) || s.company;
    const r = await q<{ id: number }>(
      `INSERT INTO competitors (owner_id, platform_user_id, username, name, bio, avatar_url, followers, company, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (owner_id, platform_user_id, source) DO NOTHING RETURNING id`,
      [user.id, prof.platformUserId, prof.username, prof.name, prof.bio, prof.avatarUrl, prof.followers, company, mode],
    );
    if (r.length) added++;
  }
  return added;
}

export async function dismissSuggestion(id: number) {
  await q("UPDATE competitor_suggestions SET dismissed = 1 WHERE id = $1 AND owner_id = $2", [id, (await requireUser()).id]);
}

/** A handle the person typed: looked up on X (one user read) and added to the suggestions, ready to track. */
export async function addSuggestion(handleInput: string, company: string): Promise<CompetitorSuggestion[]> {
  const user = await requireUser();
  const biz = await activeBusiness();
  const mode = await dataMode();
  const h = cleanHandle(handleInput);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(h)) throw new Error("That doesn't look like an X handle.");
  if (h.toLowerCase() === user.username.toLowerCase()) throw new Error("That's your own account.");
  const p = await (await source()).userByUsername(h);
  if (!p) throw new Error(`@${h} wasn't found on X.`);
  if (p.protected) throw new Error(`@${p.username} is protected, so X doesn't share their posts or engagement.`);
  // No company given: a founder who tags a listed brand in their bio joins that brand's company.
  let group = company.trim().slice(0, 120);
  const tags = bioHandles({ bio: p.bio, username: p.username }, 5).map((t) => t.toLowerCase());
  if (!group && tags.length) {
    const brand = await one<{ company: string }>(
      "SELECT company FROM competitor_suggestions WHERE owner_id = $1 AND business_id = $2 AND source = $3 AND LOWER(username) = ANY($4::text[]) ORDER BY id LIMIT 1",
      [user.id, biz.id, mode, tags],
    );
    group = brand?.company ?? "";
  }
  await q(
    `INSERT INTO competitor_suggestions (owner_id, business_id, company, username, role, platform_user_id, name, bio, avatar_url, followers, verified, source)
     VALUES ($1,$2,$3,$4,'brand',$5,$6,$7,$8,$9,1,$10)
     ON CONFLICT (owner_id, business_id, username, source) DO UPDATE SET dismissed = 0, company = excluded.company`,
    [user.id, biz.id, group || p.name || p.username, p.username, p.platformUserId, p.name, p.bio, p.avatarUrl, p.followers, mode],
  );
  return listSuggestions(biz.id, mode);
}
