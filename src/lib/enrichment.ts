import "server-only";
import { demoAiOn } from "./demo-ai";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { one, q } from "./db";
import { domainOf, websiteFor } from "./web";
import { SQL_NOW } from "./schema";
import { gates } from "./config";
import { assertWithinBudget, recordCall } from "./costs";
import { X_PRICING } from "./platforms/x/pricing";
import { xGet } from "./platforms/x/client";
import type { XPost } from "./platforms/x/map";
import type { Business } from "./data";

/**
 * Enrichment waterfall for one lead. Each step runs only if the lead survives the one before,
 * so the expensive steps (post history, email lookup) are spent on the leads most likely to matter.
 *
 *   1. Website: from the X profile (or the first link in the bio).
 *   2. Crawl it with Firecrawl (one page, main content as markdown).
 *   3. Claude checks the page against the business's rules: each matching rule adds its points,
 *      a matching "discard" rule drops the lead (e.g. a competitor).
 *   4. Recent posts (X API, 20 posts): keyword hits add points. Skipped when the website alone
 *      already passes or can't reach the threshold even with the bonus.
 *   5. Email lookup with Hunter (first + last name + company domain), only for leads that pass,
 *      and only with EMAIL_LOOKUP=on. When Hunter can't guess the person's address, its domain search
 *      looks for anyone it knows at the domain: the person (by name), else the company inbox.
 *
 * Every run ends with an `email_outcome`, so the lead card can say plainly what happened to the email.
 */

// ---------- rules ----------

export interface Rule {
  when: string;
  points: number;
  discard: boolean;
}

/** One rule per line: `condition => 8.5` or `condition => discard`. */
export function parseRules(text: string | null): Rule[] {
  return (text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const [when, rhs = ""] = l.split(/\s*=>\s*/);
      const r = rhs.trim().toLowerCase();
      if (r === "discard" || r === "drop" || r === "0 discard") return { when: when.trim(), points: 0, discard: true };
      const n = Number(r);
      return { when: when.trim(), points: Number.isFinite(n) ? n : 0, discard: false };
    })
    .filter((r) => r.when);
}

export const parseKeywords = (text: string | null) =>
  (text ?? "")
    .split(/[,\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const DEFAULT_RULES = `Consumer subscription product (app, SaaS or membership sold to consumers) => 10
Has a mobile app (App Store or Google Play) => 8.5
Mentions Stripe or Stripe Billing => 5
Mentions pricing plans, monthly or annual subscriptions => 3
B2B-only product with no consumer subscription => -5
Sells failed payment recovery, dunning or churn reduction (a competitor) => discard`;
export const DEFAULT_KEYWORDS = "subscription, subscribers, billing, stripe, churn, failed payments, mrr, arr, renewals";

// ---------- pricing ----------

const firecrawlUsd = () => Number(process.env.FIRECRAWL_USD_PER_PAGE ?? "0.005");
export const hunterUsd = () => Number(process.env.HUNTER_USD_PER_EMAIL ?? "0.05");
const POSTS = 20;
const enrichModel = () => process.env.ENRICH_MODEL || "claude-haiku-5-5";
const CLAUDE_PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** Worst case for one lead: every step runs. */
export function estimateEnrichment() {
  const [inp, out] = CLAUDE_PRICES[enrichModel()] ?? CLAUDE_PRICES["claude-opus-5-5"];
  const lines = [
    { label: "Website crawl (Firecrawl, 1 page)", cost: firecrawlUsd() },
    { label: "Rule check (Claude)", cost: 6000 * (inp / 1e6) + 600 * (out / 1e6) },
    { label: `Recent posts (X API, up to ${POSTS})`, cost: POSTS * X_PRICING.postRead },
    ...(emailLookupOn() ? [{ label: "Email lookup (Hunter, only if found)", cost: hunterUsd() }] : []),
    ...(emailLookupOn() ? [{ label: "Company inbox fallback (Hunter, only if found)", cost: hunterUsd() }] : []),
  ];
  return { lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}

export const emailLookupOn = () => (process.env.EMAIL_LOOKUP ?? "").toLowerCase() === "on" && Boolean(process.env.HUNTER_API_KEY);

// ---------- providers (swappable in tests) ----------

export interface Providers {
  crawl(url: string): Promise<{ markdown: string; finalUrl: string; title: string | null }>;
  judge(args: { business: Business; rules: Rule[]; page: string; profile: LeadProfile }): Promise<Judgement & { costUsd: number; model: string }>;
  posts(userId: string, accountId: string): Promise<string[]>;
  /** Free fallback when Firecrawl can't read a site: a plain GET of the page, HTML stripped to text. */
  fetchPage?(url: string): Promise<{ markdown: string; finalUrl: string; title: string | null }>;
  email(args: { domain: string; first: string; last: string }): Promise<{ email: string | null; score: number | null; status: string | null; charged: boolean }>;
  /** Everyone Hunter knows at a domain (up to 10). Billed only when it returns someone. */
  domainEmails?(domain: string): Promise<{ emails: DomainEmail[]; charged: boolean }>;
}

export interface DomainEmail {
  email: string;
  type: "personal" | "generic" | string;
  confidence: number | null;
  first_name: string | null;
  last_name: string | null;
  position: string | null;
}

interface LeadProfile {
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
}

const JudgementSchema = z.object({
  company_name: z.string().nullable(),
  summary: z.string(),
  rules: z.array(z.object({ n: z.number().int(), matched: z.boolean(), evidence: z.string().nullable() })),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
});
type Judgement = z.infer<typeof JudgementSchema>;

function htmlToText(html: string) {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1]?.trim() ?? null;
  const meta = [...html.matchAll(/<meta[^>]+(?:name|property)=["'](?:description|og:description|og:title)["'][^>]*content=["']([^"']*)["']/gi)].map((m) => m[1]);
  const body = html
    .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { title, text: [...meta, body].join("\n").slice(0, 20000) };
}

const live: Providers = {
  async fetchPage(url) {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EngagementIntel/1.0)", Accept: "text/html" },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { title, text } = htmlToText(await res.text());
    if (text.length < 80) throw new Error("page had almost no text");
    return { markdown: text, finalUrl: res.url || url, title };
  },
  async crawl(url) {
    const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.FIRECRAWL_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ url, formats: ["markdown"], onlyMainContent: true, timeout: 30000 }),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      error?: string;
      data?: { markdown?: string; metadata?: { title?: string | string[]; url?: string; sourceURL?: string } };
    };
    const ok = res.ok && Boolean(body.success && body.data);
    // Firecrawl only bills successful scrapes.
    await recordCall({ platform: "firecrawl", mode: "live", endpoint: "POST /v2/scrape", status: res.status, usage: {}, costUsd: ok ? firecrawlUsd() : 0, note: url });
    if (!ok || !body.data) throw new Error(`Firecrawl ${res.status}: ${body.error ?? "no content"}`);
    const t = body.data.metadata?.title;
    return {
      markdown: body.data.markdown ?? "",
      finalUrl: body.data.metadata?.url ?? body.data.metadata?.sourceURL ?? url,
      title: (Array.isArray(t) ? t[0] : t) ?? null,
    };
  },

  async judge({ business, rules, page, profile }) {
    const client = new Anthropic();
    const model = enrichModel();
    const response = await client.messages.parse({
      model,
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(JudgementSchema) },
      system: `You check a lead's company website against a list of rules for ${business.name}.
For each rule, decide if the website (or the person's X bio) clearly shows it is true. Unknown counts as not matched. Quote short evidence when matched.
Also give the company name, a one-sentence summary of what the company sells and to whom, and the person's first and last name if their X name or the site makes it clear (else null). Never guess names.`,
      messages: [
        {
          role: "user",
          content: `Rules:\n${rules.map((r, i) => `${i + 1}. ${r.when}`).join("\n")}\n\nX profile: @${profile.username}, name: ${profile.name ?? "?"}, bio: ${profile.bio ?? ""}\n\nWebsite (markdown, truncated):\n${page.slice(0, 15000)}`,
        },
      ],
    });
    if (!response.parsed_output) throw new Error(`Rule check returned no result (${response.stop_reason}).`);
    const [inp, out] = CLAUDE_PRICES[model] ?? CLAUDE_PRICES["claude-opus-5-5"];
    const costUsd = response.usage.input_tokens * (inp / 1e6) + response.usage.output_tokens * (out / 1e6);
    return { ...response.parsed_output, costUsd, model };
  },

  async posts(userId, accountId) {
    const r = await xGet<XPost[]>(
      `/users/${userId}/tweets`,
      { max_results: String(POSTS), exclude: "retweets" },
      { maxCostUsd: POSTS * X_PRICING.postRead, bill: "post", note: `post history ${accountId}` },
    );
    return (r.data ?? []).map((p) => p.text);
  },

  async email({ domain, first, last }) {
    const u = new URL("https://api.hunter.io/v2/email-finder");
    u.searchParams.set("domain", domain);
    u.searchParams.set("first_name", first);
    u.searchParams.set("last_name", last);
    const res = await fetch(u, { headers: { "X-API-KEY": process.env.HUNTER_API_KEY ?? "" }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as { data?: { email?: string | null; score?: number | null; verification?: { status?: string | null } } };
    const email = body.data?.email ?? null;
    // Hunter charges only when it finds an email.
    const charged = Boolean(email) || Number(res.headers.get("x-credits-used") ?? 0) > 0;
    await recordCall({ platform: "hunter", mode: "live", endpoint: "GET /v2/email-finder", status: res.status, usage: {}, costUsd: charged ? hunterUsd() : 0, note: domain });
    if (!res.ok && res.status !== 404) throw new Error(`Hunter ${res.status}`);
    return { email, score: body.data?.score ?? null, status: body.data?.verification?.status ?? null, charged };
  },

  async domainEmails(domain) {
    const u = new URL("https://api.hunter.io/v2/domain-search");
    u.searchParams.set("domain", domain);
    u.searchParams.set("limit", "10");
    const res = await fetch(u, { headers: { "X-API-KEY": process.env.HUNTER_API_KEY ?? "" }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as {
      data?: { emails?: { value: string; type?: string; confidence?: number | null; first_name?: string | null; last_name?: string | null; position?: string | null }[] };
    };
    const emails = (body.data?.emails ?? []).map((x) => ({
      email: x.value,
      type: x.type ?? "personal",
      confidence: x.confidence ?? null,
      first_name: x.first_name ?? null,
      last_name: x.last_name ?? null,
      position: x.position ?? null,
    }));
    // A domain search costs one credit per 10 emails returned, nothing when empty.
    const charged = emails.length > 0;
    await recordCall({ platform: "hunter", mode: "live", endpoint: "GET /v2/domain-search", status: res.status, usage: {}, costUsd: charged ? hunterUsd() : 0, note: domain });
    if (!res.ok && res.status !== 404) throw new Error(`Hunter ${res.status}`);
    return { emails, charged };
  },
};

let providers: Providers = live;
export function setEnrichmentProvidersForTests(p: Providers | null) {
  providers = p ?? live;
}

// ---------- the waterfall ----------

const NOT_COMPANY = /(^|\.)(x\.com|twitter\.com|t\.co|linktr\.ee|instagram\.com|youtube\.com|youtu\.be|linkedin\.com|github\.com|medium\.com|substack\.com|beacons\.ai|bio\.link|tiktok\.com|facebook\.com|threads\.net|bsky\.app|calendly\.com|gumroad\.com|notion\.site)$/i;

export { websiteFor, domainOf };

export interface RuleHit {
  when: string;
  points: number;
  discard: boolean;
  evidence: string | null;
}

export interface Enrichment {
  account_id: string;
  business_id: number;
  status: "no_website" | "discarded" | "below_threshold" | "passed" | "error";
  website: string | null;
  domain: string | null;
  company_name: string | null;
  company_summary: string | null;
  rule_hits: RuleHit[];
  website_score: number;
  keyword_hits: string[];
  post_points: number;
  total_score: number;
  threshold: number;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  email_score: number | null;
  email_status: string | null;
  /** What happened to the email, in one word the UI turns into a sentence. Missing on runs before it existed. */
  email_outcome?: EmailOutcome;
  /** "person" when the address is theirs, "inbox" for a company address like hello@. */
  email_kind?: "person" | "inbox" | null;
  steps: string[];
  cost_usd: number;
  error: string | null;
  /** Why the site couldn't be read, when the crawl and its fallbacks all failed. */
  site_error?: string | null;
  updated_at?: string;
}

export type EmailOutcome =
  | "found" // their own address
  | "inbox" // only the company's shared inbox
  | "not_found" // Hunter looked and had nothing
  | "not_passed" // the lead didn't pass, so no lookup ran
  | "off" // EMAIL_LOOKUP is off
  | "no_domain" // no company domain (no site, or a link-in-bio / social site)
  | "no_name"; // no clear first and last name, and the domain search had nothing either

export function enrichmentReady(): string | null {
  if (!gates.enrichment()) return "Enrichment is off. Set ENRICHMENT=on, FIRECRAWL_API_KEY and ANTHROPIC_API_KEY.";
  return null;
}

/** Runs the waterfall for one lead and stores the result. Live data only. */
export async function enrichLead(accountId: string, business: Business, opts: { testing?: boolean } = {}): Promise<Enrichment> {
  if (!opts.testing) {
    const off = enrichmentReady();
    if (off) throw new Error(off);
  }
  const acc = await one<{ platform_user_id: string; username: string; name: string | null; bio: string | null; website: string | null; protected: number; source: string }>(
    "SELECT platform_user_id, username, name, bio, website, protected, source FROM accounts WHERE id = $1",
    [accountId],
  );
  if (!acc) throw new Error("Unknown lead.");
  if (acc.protected) throw new Error("Protected account: not enriched.");
  if (acc.source !== "live" && !opts.testing) throw new Error("Enrichment only runs on live leads.");
  await assertWithinBudget(estimateEnrichment().total);

  const rules = parseRules(business.enrich_rules);
  if (!rules.length) throw new Error("Add your enrichment rules in Business & ICP first.");
  const threshold = business.enrich_threshold ?? 8;
  const e: Enrichment = {
    account_id: accountId,
    business_id: business.id,
    status: "no_website",
    website: websiteFor(acc),
    domain: null,
    company_name: null,
    company_summary: null,
    rule_hits: [],
    website_score: 0,
    keyword_hits: [],
    post_points: 0,
    total_score: 0,
    threshold,
    first_name: null,
    last_name: null,
    email: null,
    email_score: null,
    email_status: null,
    steps: [],
    cost_usd: 0,
    error: null,
    site_error: null,
  };
  try {
    if (!e.website) {
      e.email_outcome = "no_domain";
      e.steps.push("No website on the profile: stopped.");
      return await save(e);
    }

    // 2. crawl, with retries and a free fallback; an unreadable site doesn't stop the waterfall
    await setStep(accountId, business.id, "crawl");
    const site = await readSite(e.website);
    if (site.charged) e.cost_usd += firecrawlUsd();
    e.domain = domainOf(site.page?.finalUrl ?? e.website) ?? domainOf(e.website);
    if (site.page) {
      e.steps.push(`Read ${e.domain}${site.page.title ? ` ("${site.page.title}")` : ""}${site.via !== "Firecrawl" ? ` via ${site.via}` : ""}.`);
    } else {
      e.site_error = site.errors.join(" | ").slice(0, 1500);
      e.steps.push(`Couldn't read ${e.domain ?? "the site"} (not charged). Scored from the bio instead.`);
    }

    // 3. rules
    await setStep(accountId, business.id, "rules");
    const j = await providers.judge({ business, rules, page: site.page?.markdown ?? "", profile: acc });
    e.cost_usd += j.costUsd;
    await recordCall({ platform: "anthropic", mode: "live", endpoint: `POST /v1/messages (${j.model})`, status: 200, usage: {}, costUsd: j.costUsd, note: `enrich rules @${acc.username}` });
    e.company_name = j.company_name;
    e.company_summary = j.summary;
    e.first_name = j.first_name;
    e.last_name = j.last_name;
    e.rule_hits = j.rules
      .filter((r) => r.matched && rules[r.n - 1])
      .map((r) => ({ ...rules[r.n - 1], evidence: r.evidence }));
    e.website_score = e.rule_hits.reduce((s, r) => s + (r.discard ? 0 : r.points), 0);
    e.total_score = e.website_score;
    const discard = e.rule_hits.find((r) => r.discard);
    if (discard) {
      e.status = "discarded";
      e.email_outcome = "not_passed";
      e.steps.push(`Discarded: ${discard.when}.`);
      return await save(e);
    }
    e.steps.push(`Website score ${fmt(e.website_score)} (pass at ${fmt(threshold)}).`);

    // 4. recent posts, only when they can change the outcome
    const keywords = parseKeywords(business.enrich_keywords);
    const bonus = business.enrich_keyword_points ?? 3;
    if (e.website_score >= threshold) {
      e.steps.push("Already passes: skipped the post check.");
    } else if (!keywords.length || e.website_score + bonus < threshold) {
      e.steps.push("Post check can't lift it over the threshold: skipped.");
    } else {
      await setStep(accountId, business.id, "posts");
      const texts = await providers.posts(acc.platform_user_id, accountId);
      e.cost_usd += texts.length * X_PRICING.postRead;
      const all = texts.join("\n").toLowerCase();
      e.keyword_hits = keywords.filter((k) => new RegExp(`\\b${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(all));
      e.post_points = e.keyword_hits.length ? bonus : 0;
      e.total_score = e.website_score + e.post_points;
      e.steps.push(
        e.keyword_hits.length ? `Recent posts mention ${e.keyword_hits.join(", ")}: +${fmt(bonus)}.` : `No keywords in ${texts.length} recent posts.`,
      );
    }

    if (e.total_score < threshold) {
      e.status = "below_threshold";
      e.email_outcome = "not_passed";
      e.steps.push(`Stopped below the threshold (${fmt(e.total_score)} < ${fmt(threshold)}).`);
      return await save(e);
    }
    e.status = "passed";

    // 5. email
    if (!emailLookupOn() && !opts.testing) {
      e.email_outcome = "off";
      e.steps.push("Email lookup is off (EMAIL_LOOKUP).");
    } else {
      await setStep(accountId, business.id, "email");
      await lookupEmail(e);
    }
    return await save(e);
  } catch (err) {
    e.status = "error";
    e.error = err instanceof Error ? err.message : String(err);
    e.steps.push(`Error: ${e.error}`);
    return await save(e);
  }
}

const GENERIC_ORDER = ["founders", "founder", "hello", "hi", "team", "contact", "sales", "info", "support"];

/**
 * Finds an email for an enriched lead: Hunter's email finder (name + domain), then its domain search,
 * which picks the person by name, else the company inbox. Sets email, email_kind, email_outcome and a step.
 */
async function lookupEmail(e: Enrichment) {
  if (!e.domain || NOT_COMPANY.test(e.domain)) {
    e.email_outcome = "no_domain";
    e.steps.push(e.domain ? `${e.domain} isn't a company domain: no email lookup.` : "No company domain for the email lookup.");
    return;
  }
  const first = e.first_name?.trim();
  const last = e.last_name?.trim();
  if (first && last) {
    const r = await providers.email({ domain: e.domain, first, last });
    if (r.charged) e.cost_usd += hunterUsd();
    if (r.email) {
      Object.assign(e, { email: r.email, email_score: r.score, email_status: r.status, email_kind: "person", email_outcome: "found" });
      e.steps.push(`Found ${r.email}${r.score != null ? ` (confidence ${r.score})` : ""}.`);
      return;
    }
    e.steps.push(`Hunter couldn't guess ${first} ${last}'s address at ${e.domain} (not charged).`);
  } else {
    e.steps.push("No clear first and last name: skipped the name lookup.");
  }
  if (!providers.domainEmails) {
    e.email_outcome = first && last ? "not_found" : "no_name";
    return;
  }
  const d = await providers.domainEmails(e.domain);
  if (d.charged) e.cost_usd += hunterUsd();
  const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  const mine = d.emails.find((x) => last && norm(x.last_name) === norm(last) && (!first || !x.first_name || norm(x.first_name)[0] === norm(first)[0]));
  const inbox = d.emails
    .filter((x) => x.type === "generic")
    .sort((a, b) => rank(a.email) - rank(b.email) || (b.confidence ?? 0) - (a.confidence ?? 0))[0];
  const pick = mine ?? inbox;
  if (!pick) {
    e.email_outcome = first && last ? "not_found" : "no_name";
    e.steps.push(
      d.emails.length
        ? `Hunter knows ${d.emails.length} other ${d.emails.length === 1 ? "person" : "people"} at ${e.domain}, but not them and no shared inbox.`
        : `Hunter has no emails at ${e.domain} (not charged).`,
    );
    return;
  }
  Object.assign(e, { email: pick.email, email_score: pick.confidence, email_status: null, email_kind: mine ? "person" : "inbox", email_outcome: mine ? "found" : "inbox" });
  e.steps.push(mine ? `Found ${pick.email} in Hunter's list for ${e.domain}.` : `Only a company inbox at ${e.domain}: ${pick.email}.`);
}

function rank(email: string) {
  const i = GENERIC_ORDER.indexOf(email.split("@")[0].toLowerCase());
  return i < 0 ? GENERIC_ORDER.length : i;
}

/**
 * "Find email" on one lead, outside the waterfall: for passed leads whose lookup missed or was skipped,
 * or leads below the pass score you still want to reach. Needs a finished enrichment (for the domain).
 */
export async function findEmailFor(accountId: string, business: Business, opts: { testing?: boolean } = {}): Promise<Enrichment> {
  if (!opts.testing && !emailLookupOn()) throw new Error("Email lookup is off. Set EMAIL_LOOKUP=on and HUNTER_API_KEY.");
  const row = await one<{ data: string }>("SELECT data FROM enrichments WHERE account_id = $1 AND business_id = $2", [accountId, business.id]);
  if (!row) throw new Error("Enrich this lead first.");
  const e = JSON.parse(row.data) as Enrichment;
  if (e.email) return e;
  await assertWithinBudget(hunterUsd() * 2);
  if (!e.domain && e.website) e.domain = domainOf(e.website);
  if (!e.first_name || !e.last_name) {
    const acc = await one<{ name: string | null }>("SELECT name FROM accounts WHERE id = $1", [accountId]);
    const parts = (acc?.name ?? "").replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) [e.first_name, e.last_name] = [parts[0], parts[parts.length - 1]];
  }
  e.steps.push("You asked for an email:");
  const before = e.cost_usd;
  await lookupEmail(e);
  if (e.cost_usd === before && !e.email) e.steps.push("Nothing charged.");
  await save(e);
  return e;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

/** The same site with and without www, so a bad redirect on one doesn't sink the crawl. */
function siteVariants(url: string): string[] {
  try {
    const u = new URL(url);
    u.protocol = "https:";
    const alt = new URL(u);
    alt.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
    return [...new Set([url, alt.toString()])];
  } catch {
    return [url];
  }
}

/**
 * Reads a lead's site: Firecrawl, then Firecrawl on the www / non-www variant, then a plain fetch.
 * Returns null (with the reasons) when nothing works, so the waterfall can carry on from the bio.
 */
async function readSite(url: string): Promise<{ page: { markdown: string; finalUrl: string; title: string | null } | null; charged: boolean; errors: string[]; via: string }> {
  const errors: string[] = [];
  for (const u of siteVariants(url)) {
    try {
      return { page: await providers.crawl(u), charged: true, errors, via: "Firecrawl" };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }
  if (providers.fetchPage) {
    try {
      return { page: await providers.fetchPage(url), charged: false, errors, via: "direct fetch" };
    } catch (err) {
      errors.push(`Direct fetch: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { page: null, charged: false, errors, via: "" };
}

/** Reads a company's own site for the ICP draft: Firecrawl when enrichment is on, else a plain fetch. */
export async function readCompanySite(url: string) {
  // Local demo mode stays offline: the canned AI doesn't read the page anyway.
  if (demoAiOn() && !gates.enrichment()) return { markdown: "(demo site)", finalUrl: url, title: null, costUsd: 0 };
  if (gates.enrichment()) {
    const r = await readSite(url);
    if (r.page) return { ...r.page, costUsd: r.charged ? firecrawlUsd() : 0 };
    throw new Error(`Couldn't read ${url}: ${r.errors[0] ?? "no content"}`);
  }
  if (!providers.fetchPage) throw new Error("Website reading is not available.");
  return { ...(await providers.fetchPage(url)), costUsd: 0 };
}

/** Where each lead's run is right now, for the live progress on the lead card. */
export type EnrichStep = "queued" | "crawl" | "rules" | "posts" | "email" | "done" | `error:${string}`;
async function setStep(accountId: string, businessId: number, step: EnrichStep) {
  await q(
    `INSERT INTO enrich_progress (account_id, business_id, step, updated_at) VALUES ($1,$2,$3,${SQL_NOW})
     ON CONFLICT (account_id, business_id) DO UPDATE SET step = excluded.step, updated_at = excluded.updated_at`,
    [accountId, businessId, step],
  );
}

/** A run that failed before it could save a result: the card shows the reason. */
export async function setStepError(accountId: string, businessId: number, message: string) {
  await setStep(accountId, businessId, `error:${message.slice(0, 500)}` as EnrichStep);
}

export async function markQueued(accountIds: string[], businessId: number) {
  for (const id of accountIds) await setStep(id, businessId, "queued");
}

export async function enrichProgress(accountIds: string[], businessId: number) {
  const rows = await q<{ account_id: string; step: EnrichStep }>(
    "SELECT account_id, step FROM enrich_progress WHERE business_id = $1 AND account_id = ANY($2::text[])",
    [businessId, accountIds],
  );
  return Object.fromEntries(rows.map((r) => [r.account_id, r.step])) as Record<string, EnrichStep>;
}

async function save(e: Enrichment): Promise<Enrichment> {
  await setStep(e.account_id, e.business_id, "done");
  await q(
    `INSERT INTO enrichments (account_id, business_id, data, status, total_score, email, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,${SQL_NOW})
     ON CONFLICT (account_id, business_id) DO UPDATE SET data=excluded.data, status=excluded.status,
       total_score=excluded.total_score, email=excluded.email, updated_at=excluded.updated_at`,
    [e.account_id, e.business_id, JSON.stringify(e), e.status, e.total_score, e.email],
  );
  return e;
}
