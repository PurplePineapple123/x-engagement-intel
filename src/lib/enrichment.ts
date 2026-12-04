import "server-only";
import { demoAiOn } from "./demo-ai";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { one, q } from "./db";
import { bioHandles, domainOf, websiteFor } from "./web";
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
 *
 * The paid contact fields are separate clicks (`lookupFields`), never part of Enrich, so people pay only
 * for the ones they want:
 *   - Email with Hunter (first + last name + company domain), only with EMAIL_LOOKUP=on. When Hunter can't
 *     guess the person's address, its domain search looks for anyone it knows at the domain: the person
 *     (by name), else the company inbox.
 *   - LinkedIn: free first (a linkedin.com/in link in their bio or on their site, or the one Hunter returned
 *     with the email), then People Data Labs' person match on their X profile + name + company domain,
 *     only with LINKEDIN_LOOKUP=on (+ PDL_API_KEY). PDL bills a match only.
 * Enrich still fills in a LinkedIn link when one is free (bio, site).
 *
 * Every record has an `email_outcome` and a `linkedin_outcome`, so the lead card can say plainly what happened.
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
/** One People Data Labs person match (Pro, monthly). Their free plan gives 100 a month; we still price at the paid rate. */
export const pdlUsd = () => Number(process.env.PDL_USD_PER_MATCH ?? "0.28");
const POSTS = 20;
const enrichModel = () => process.env.ENRICH_MODEL || "claude-haiku-5-5";
const CLAUDE_PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

/** Worst case for one lead's Enrich (company and fit): every step runs. Email and LinkedIn are separate. */
export function estimateEnrichment() {
  const [inp, out] = CLAUDE_PRICES[enrichModel()] ?? CLAUDE_PRICES["claude-opus-5-5"];
  const lines = [
    { label: "Website crawl (Firecrawl, 1 page)", cost: firecrawlUsd() },
    { label: "Rule check (Claude)", cost: 6000 * (inp / 1e6) + 600 * (out / 1e6) },
    { label: `Recent posts (X API, up to ${POSTS})`, cost: POSTS * X_PRICING.postRead },
  ];
  return { lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}

export type ContactField = "email" | "linkedin";
export const CONTACT_FIELDS: ContactField[] = ["email", "linkedin"];

/** Worst case for one field on one lead: email can take two Hunter calls (their name, then the company list). */
export function fieldWorstCase(f: ContactField) {
  return f === "email" ? hunterUsd() * 2 : pdlUsd();
}

/** Why a field can't be looked up right now, or null. */
export function fieldBlocked(f: ContactField): string | null {
  if (f === "email") return emailLookupOn() ? null : "Email lookup is off. Set EMAIL_LOOKUP=on and HUNTER_API_KEY.";
  return linkedinLookupOn() ? null : "LinkedIn lookup is off. Set LINKEDIN_LOOKUP=on and PDL_API_KEY.";
}

export const emailLookupOn = () => (process.env.EMAIL_LOOKUP ?? "").toLowerCase() === "on" && Boolean(process.env.HUNTER_API_KEY);
export const linkedinLookupOn = () => (process.env.LINKEDIN_LOOKUP ?? "").toLowerCase() === "on" && Boolean(process.env.PDL_API_KEY);

// ---------- providers (swappable in tests) ----------

export interface Providers {
  crawl(url: string): Promise<{ markdown: string; finalUrl: string; title: string | null }>;
  judge(args: { business: Business; rules: Rule[]; page: string; profile: LeadProfile }): Promise<Judgement & { costUsd: number; model: string }>;
  posts(userId: string, accountId: string): Promise<string[]>;
  /** Free fallback when Firecrawl can't read a site: a plain GET of the page, HTML stripped to text. */
  fetchPage?(url: string): Promise<{ markdown: string; finalUrl: string; title: string | null }>;
  email(args: { domain: string; first: string; last: string }): Promise<{ email: string | null; score: number | null; status: string | null; charged: boolean; linkedin?: string | null }>;
  /** People Data Labs person match: their LinkedIn URL from their X profile, name and company. Billed only on a match. */
  linkedin?(args: { username: string; name: string | null; domain: string | null; company: string | null }): Promise<{ url: string | null; likelihood: number | null; charged: boolean }>;
  /** An X account's profile (for a company they tag in their bio). One X user read. */
  xProfile?(username: string): Promise<{ name: string | null; bio: string | null; website: string | null } | null>;
  /** A company's domain from its name (Hunter domain search). Billed only when Hunter knows the company. */
  companyDomain?(name: string): Promise<{ domain: string | null; charged: boolean }>;
  /** Email addresses printed on the company's own site (home, contact, about pages). Free unless it needs Firecrawl. */
  siteEmails?(domain: string): Promise<{ emails: string[]; costUsd: number }>;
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
  linkedin?: string | null;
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
    return { email, score: body.data?.score ?? null, status: body.data?.verification?.status ?? null, charged, linkedin: (body.data as { linkedin_url?: string | null } | undefined)?.linkedin_url ?? null };
  },

  async linkedin({ username, name, domain, company }) {
    const u = new URL("https://api.peopledatalabs.com/v5/person/enrich");
    // Their X profile is the anchor; name and company make the match surer.
    u.searchParams.set("profile", `twitter.com/${username}`);
    if (name) u.searchParams.set("name", name);
    if (domain) u.searchParams.set("company", domain);
    else if (company) u.searchParams.set("company", company);
    u.searchParams.set("min_likelihood", "6");
    u.searchParams.set("required", "linkedin_url");
    u.searchParams.set("titlecase", "false");
    const res = await fetch(u, { headers: { "X-Api-Key": process.env.PDL_API_KEY ?? "" }, cache: "no-store", signal: AbortSignal.timeout(20000) });
    const body = (await res.json().catch(() => ({}))) as { likelihood?: number; data?: { linkedin_url?: string | null }; error?: { message?: string } };
    // PDL bills a match (200) only; 404 means no one matched.
    const charged = res.status === 200;
    await recordCall({ platform: "pdl", mode: "live", endpoint: "GET /v5/person/enrich", status: res.status, usage: {}, costUsd: charged ? pdlUsd() : 0, note: `@${username}` });
    if (!res.ok && res.status !== 404) throw new Error(`People Data Labs ${res.status}: ${body.error?.message ?? "lookup failed"}`);
    return { url: normalizeLinkedIn(body.data?.linkedin_url ?? null), likelihood: body.likelihood ?? null, charged };
  },

  async domainEmails(domain) {
    const u = new URL("https://api.hunter.io/v2/domain-search");
    u.searchParams.set("domain", domain);
    u.searchParams.set("limit", "10");
    const res = await fetch(u, { headers: { "X-API-KEY": process.env.HUNTER_API_KEY ?? "" }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as {
      data?: { emails?: { value: string; type?: string; confidence?: number | null; first_name?: string | null; last_name?: string | null; position?: string | null; linkedin?: string | null }[] };
    };
    const emails = (body.data?.emails ?? []).map((x) => ({
      email: x.value,
      type: x.type ?? "personal",
      confidence: x.confidence ?? null,
      first_name: x.first_name ?? null,
      last_name: x.last_name ?? null,
      position: x.position ?? null,
      linkedin: x.linkedin ?? null,
    }));
    // A domain search costs one credit per 10 emails returned, nothing when empty.
    const charged = emails.length > 0;
    await recordCall({ platform: "hunter", mode: "live", endpoint: "GET /v2/domain-search", status: res.status, usage: {}, costUsd: charged ? hunterUsd() : 0, note: domain });
    if (!res.ok && res.status !== 404) throw new Error(`Hunter ${res.status}`);
    return { emails, charged };
  },
};

/** Pages that usually print an address; privacy policies almost always do. Used when the home page doesn't link them. */
const CONTACT_PATHS = ["/contact", "/contact-us", "/pages/contact", "/about", "/privacy", "/privacy-policy", "/policies/privacy-policy", "/terms"];
const CONTACT_LINK = /(contact|about|privacy|terms|legal|support|imprint|impressum)/i;

/** Every email on a page: plain text, mailto links, and Cloudflare's obfuscated ones. */
export function emailsInHtml(html: string): string[] {
  const out = new Set<string>();
  const decoded = html.replace(/&#64;|&#x40;|\[at\]|\(at\)/gi, "@").replace(/%40/g, "@");
  for (const m of decoded.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g)) out.add(m[0].toLowerCase());
  for (const m of html.matchAll(/data-cfemail=["']([0-9a-f]+)["']/gi)) {
    const hex = m[1];
    const key = parseInt(hex.slice(0, 2), 16);
    let em = "";
    for (let i = 2; i < hex.length; i += 2) em += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    if (em.includes("@")) out.add(em.toLowerCase());
  }
  // Image names like logo@2x.png, and the placeholder addresses site builders ship with.
  return [...out].filter(
    (x) => !/\.(png|jpe?g|gif|svg|webp|css|js)$/.test(x) && !/@(example\.|domain\.|email\.|sentry|wixpress\.com|yourdomain|mysite|company\.com)/.test(x) && x.length < 80,
  );
}

async function getHtml(url: string): Promise<string | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; EngagementIntel/1.0)", Accept: "text/html" },
      redirect: "follow",
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? (await res.text()).slice(0, 2_000_000) : null;
  } catch {
    return null;
  }
}

live.siteEmails = async (domain) => {
  const home = await getHtml(`https://${domain}`);
  // Follow the site's own contact / about / privacy links, else the usual paths.
  const linked = home
    ? [...home.matchAll(/href=["']([^"'#?]+)["']/gi)]
        .map((m) => m[1])
        .filter((h) => CONTACT_LINK.test(h))
        .map((h) => {
          try {
            const u = new URL(h, `https://${domain}`);
            return rootDomain(u.hostname) === rootDomain(domain) ? u.toString() : null;
          } catch {
            return null;
          }
        })
        .filter((u): u is string => Boolean(u))
    : [];
  const urls = [...new Set([...linked, ...CONTACT_PATHS.map((p) => `https://${domain}${p}`)])].slice(0, 8);
  const pages = [home, ...(await Promise.all(urls.map(getHtml)))];
  let costUsd = 0;
  let found = pages.flatMap((h) => (h ? emailsInHtml(h) : []));
  // The site blocks plain requests: one Firecrawl read of the contact page.
  if (!found.length && pages.every((h) => !h)) {
    try {
      const page = await live.crawl(`https://${domain}/contact`);
      costUsd = firecrawlUsd();
      found = emailsInHtml(page.markdown);
    } catch {
      // Nothing more to try.
    }
  }
  return { emails: [...new Set(found)], costUsd };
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
  /** Where the company website came from, for "Why": their profile, a company they tag, another lead, Hunter. */
  website_source?: string | null;
  /** The company-site search ran (bio link, tagged accounts, known companies, Hunter), so retrying won't find more. */
  domain_checked?: boolean;
  /** Hunter's company list and their website were both checked, so "Try company inbox" has nothing left. */
  inbox_checked?: boolean;
  /** The company domain that inbox check ran on: a different domain later is worth one more lookup. */
  inbox_domain?: string | null;
  /** "person" when the address is theirs, "inbox" for a company address like hello@. */
  email_kind?: "person" | "inbox" | null;
  steps: string[];
  cost_usd: number;
  error: string | null;
  /** Their LinkedIn profile URL (https://www.linkedin.com/in/...), when one was found. */
  linkedin_url?: string | null;
  /** What happened to the LinkedIn lookup. Missing on runs before it existed. */
  linkedin_outcome?: LinkedInOutcome;
  /** Where the LinkedIn URL came from. */
  linkedin_source?: "profile" | "hunter" | "pdl" | null;
  /** Why the site couldn't be read, when the crawl and its fallbacks all failed. */
  site_error?: string | null;
  updated_at?: string;
}

export type EmailOutcome =
  | "not_asked" // nobody clicked Find email yet
  | "found" // their own address
  | "inbox" // only the company's shared inbox
  | "not_found" // Hunter looked and had nothing
  | "not_passed" // the lead didn't pass, so no lookup ran
  | "off" // EMAIL_LOOKUP is off
  | "no_domain" // no company domain (no site, or a link-in-bio / social site)
  | "no_name"; // no clear first and last name, and the domain search had nothing either

export type LinkedInOutcome =
  | "not_asked" // nobody clicked Find LinkedIn yet
  | "found"
  | "not_found" // looked (free sources and PDL) and found nothing
  | "not_passed" // the lead didn't pass, so no lookup ran
  | "off"; // LINKEDIN_LOOKUP is off and the free sources had nothing

/** A LinkedIn person URL in a canonical form, or null if it isn't one. */
export function normalizeLinkedIn(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const m = /(?:^|[\s/.(])(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9\-_%.]+)/i.exec(` ${raw.trim()}`);
  if (m) return `https://www.linkedin.com/in/${m[1].replace(/[.,)]+$/, "")}`;
  // Hunter sometimes gives just the handle.
  if (/^[A-Za-z0-9\-_%]{3,100}$/.test(raw.trim())) return `https://www.linkedin.com/in/${raw.trim()}`;
  return null;
}

/** The one person-profile link on a page; null when there are none or several (a team page could be anyone's). */
export function soleLinkedIn(text: string | null | undefined): string | null {
  const all = new Set([...(text ?? "").matchAll(/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]+/gi)].map((m) => normalizeLinkedIn(m[0])?.toLowerCase()));
  return all.size === 1 ? normalizeLinkedIn([...all][0]) : null;
}

/** A linkedin.com/in link anywhere in some text (a bio, a website page). Never a bare handle. */
export function linkedInIn(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = /(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9\-_%]+/i.exec(text);
  return m ? normalizeLinkedIn(m[0]) : null;
}

/** The registrable domain Hunter knows: go.synthesys.app -> synthesys.app, shop.acme.co.uk -> acme.co.uk. */
export function rootDomain(d: string): string {
  const parts = d.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  const two = parts.slice(-2);
  const keep = /^(co|com|org|net|ac|gov|edu)$/.test(two[0]) && two[1].length === 2 ? 3 : 2;
  return parts.slice(-keep).join(".");
}

const usable = (url: string | null) => {
  const d = url ? domainOf(url) : null;
  return d && !NOT_COMPANY.test(d) ? url : null;
};

/**
 * Finds the company website for a lead, cheapest source first:
 *   1. a link on their profile or in their bio;
 *   2. a company they tag in their bio (@OrionSleep): its profile, from our own records or one X user read;
 *   3. the same company on another lead we already enriched (free);
 *   4. Hunter's company lookup by name (billed only when Hunter knows it).
 */
export async function resolveCompanySite(
  acc: { username: string; bio: string | null; website: string | null },
  company: string | null,
  opts: { testing?: boolean } = {},
): Promise<{ url: string | null; source: string | null; costUsd: number; company: string | null }> {
  const own = usable(websiteFor(acc));
  if (own) return { url: own, source: "their X profile", costUsd: 0, company };
  let costUsd = 0;
  let name = company;
  for (const h of bioHandles(acc)) {
    const known = await one<{ website: string | null; bio: string | null; name: string | null }>(
      "SELECT website, bio, name FROM accounts WHERE lower(username) = lower($1) ORDER BY fetched_at DESC NULLS LAST LIMIT 1",
      [h],
    );
    let prof: { website: string | null; bio: string | null; name: string | null } | null = known ?? null;
    if (!prof && providers.xProfile && (opts.testing || gates.liveEngagement())) {
      try {
        prof = await providers.xProfile(h);
        costUsd += X_PRICING.userRead;
      } catch {
        prof = null;
      }
    }
    const site = prof ? usable(websiteFor({ website: prof.website, bio: prof.bio })) : null;
    if (site) return { url: site, source: `@${h}'s X profile`, costUsd, company: name ?? prof?.name ?? null };
    if (!name && prof?.name) name = prof.name;
  }
  if (!name) return { url: null, source: null, costUsd, company: null };
  const seen = await one<{ domain: string }>(
    `SELECT data::jsonb->>'domain' AS domain FROM enrichments
     WHERE lower(data::jsonb->>'company_name') = lower($1) AND data::jsonb->>'domain' IS NOT NULL LIMIT 1`,
    [name],
  );
  if (seen?.domain && !NOT_COMPANY.test(seen.domain)) return { url: `https://${seen.domain}`, source: `another lead at ${name}`, costUsd, company: name };
  if (providers.companyDomain && (opts.testing || emailLookupOn())) {
    const r = await providers.companyDomain(name);
    if (r.charged) costUsd += hunterUsd();
    if (r.domain && !NOT_COMPANY.test(r.domain)) return { url: `https://${r.domain}`, source: `Hunter's lookup of "${name}"`, costUsd, company: name };
  }
  return { url: null, source: null, costUsd, company: name };
}

export function enrichmentReady(): string | null {
  if (!gates.enrichment()) return "Enrichment is off. Set ENRICHMENT=on, FIRECRAWL_API_KEY and ANTHROPIC_API_KEY.";
  return null;
}

/** Runs the waterfall for one lead and stores the result. Live data only. */
export async function enrichLead(accountId: string, business: Business, opts: { testing?: boolean; more?: boolean } = {}): Promise<Enrichment> {
  // Part of a field lookup: the run isn't done when the company step is.
  const save = (x: Enrichment) => saveEnrichment(x, !opts.more);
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
    email_outcome: "not_asked",
    linkedin_outcome: "not_asked",
  };
  // Re-enriching keeps the email and LinkedIn you already paid for.
  const prev = await one<{ data: string }>("SELECT data FROM enrichments WHERE account_id = $1 AND business_id = $2", [accountId, business.id]);
  if (prev) {
    const p = JSON.parse(prev.data) as Enrichment;
    if (p.email) Object.assign(e, { email: p.email, email_score: p.email_score, email_status: p.email_status, email_kind: p.email_kind, email_outcome: p.email_outcome ?? "found" });
    else if (p.email_outcome === "not_found" || p.email_outcome === "no_name") e.email_outcome = p.email_outcome;
    if (p.linkedin_url) Object.assign(e, { linkedin_url: p.linkedin_url, linkedin_source: p.linkedin_source, linkedin_outcome: "found" });
    else if (p.linkedin_outcome === "not_found") e.linkedin_outcome = "not_found";
  }
  let siteLinkedIn: string | null = null;
  try {
    // 1. Their company site: profile link, a tagged company, a known company, or Hunter by name.
    const ai = await one<{ company: string | null }>("SELECT company FROM ai_scores WHERE account_id = $1 AND business_id = $2", [accountId, business.id]);
    const site0 = await resolveCompanySite(acc, ai?.company ?? null, opts);
    e.cost_usd += site0.costUsd;
    e.website = site0.url;
    e.website_source = site0.source;
    e.domain_checked = true;
    if (site0.company && !e.company_name) e.company_name = site0.company;
    if (e.website && site0.source !== "their X profile") e.steps.push(`Company site ${domainOf(e.website)}, from ${site0.source}.`);
    if (!e.website) {
      if (!e.email) e.email_outcome = "no_domain";
      takeFreeLinkedIn(e, [acc.bio]);
      e.steps.push(`No company website found (profile, tagged accounts${site0.company ? `, "${site0.company}"` : ""}): stopped.`);
      return await save(e);
    }

    // 2. crawl, with retries and a free fallback; an unreadable site doesn't stop the waterfall
    await setStep(accountId, business.id, "crawl");
    const site = await readSite(e.website);
    if (site.charged) e.cost_usd += firecrawlUsd();
    e.domain = domainOf(site.page?.finalUrl ?? e.website) ?? domainOf(e.website);
    siteLinkedIn = soleLinkedIn(site.page?.markdown);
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
    e.company_name = j.company_name ?? e.company_name;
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
      takeFreeLinkedIn(e, [acc.bio, acc.website, siteLinkedIn]);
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
      takeFreeLinkedIn(e, [acc.bio, acc.website, siteLinkedIn]);
      e.steps.push(`Stopped below the threshold (${fmt(e.total_score)} < ${fmt(threshold)}).`);
      return await save(e);
    }
    e.status = "passed";
    // Email and LinkedIn are their own clicks; a LinkedIn link they posted themselves is free.
    takeFreeLinkedIn(e, [acc.bio, acc.website, siteLinkedIn]);
    return await save(e);
  } catch (err) {
    e.status = "error";
    e.error = err instanceof Error ? err.message : String(err);
    e.steps.push(`Error: ${e.error}`);
    return await save(e);
  }
}

const GENERIC_ORDER = ["founders", "founder", "hello", "hi", "team", "contact", "sales", "info", "support", "help", "press", "privacy", "legal"];

/**
 * Finds an email for an enriched lead: Hunter's email finder (name + domain), then its domain search,
 * which picks the person by name, else the company inbox. Sets email, email_kind, email_outcome and a step.
 */
async function lookupEmail(e: Enrichment, opts: { inboxOnly?: boolean } = {}) {
  if (e.domain && !NOT_COMPANY.test(e.domain) && rootDomain(e.domain) !== e.domain) {
    e.steps.push(`Using ${rootDomain(e.domain)} (the company domain behind ${e.domain}).`);
    e.domain = rootDomain(e.domain);
  }
  if (!e.domain || NOT_COMPANY.test(e.domain)) {
    e.email_outcome = "no_domain";
    e.steps.push(e.domain ? `${e.domain} isn't a company domain: no email lookup.` : "No company domain for the email lookup.");
    return;
  }
  const first = e.first_name?.trim();
  const last = e.last_name?.trim();
  if (opts.inboxOnly) {
    e.steps.push("Their own address wasn't found before: looking for a company inbox.");
  } else if (first && last) {
    const r = await providers.email({ domain: e.domain, first, last });
    if (r.charged) e.cost_usd += hunterUsd();
    takeHunterLinkedIn(e, r.linkedin);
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
    if (await fromSite(e, first, last)) return;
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
  if (mine) takeHunterLinkedIn(e, mine.linkedin);
  const pick = mine ?? inbox;
  if (!pick) {
    e.steps.push(
      d.emails.length
        ? `Hunter knows ${d.emails.length} other ${d.emails.length === 1 ? "person" : "people"} at ${e.domain}, but not them and no shared inbox.`
        : `Hunter has no emails at ${e.domain} (not charged).`,
    );
    // Last resort: an address the company prints on its own site.
    if (await fromSite(e, first, last)) return;
    e.email_outcome = first && last ? "not_found" : "no_name";
    Object.assign(e, { inbox_checked: true, inbox_domain: e.domain });
    return;
  }
  Object.assign(e, { email: pick.email, email_score: pick.confidence, email_status: null, email_kind: mine ? "person" : "inbox", email_outcome: mine ? "found" : "inbox" });
  e.steps.push(mine ? `Found ${pick.email} in Hunter's list for ${e.domain}.` : `Only a company inbox at ${e.domain}: ${pick.email}.`);
}

/** Looks for an email on the company's own site: theirs (by name), else the best shared inbox. */
async function fromSite(e: Enrichment, first?: string, last?: string): Promise<boolean> {
  if (!providers.siteEmails || !e.domain) return false;
  const r = await providers.siteEmails(e.domain);
  e.cost_usd += r.costUsd;
  const root = e.domain.replace(/^www\./, "");
  const own = r.emails.filter((x) => x.split("@")[1] === root || x.split("@")[1].endsWith(`.${root}`));
  const pool = own.length ? own : r.emails;
  const norm = (x: string | undefined) => (x ?? "").toLowerCase().normalize("NFD").replace(/[^a-z]/g, "");
  const local = (x: string) => x.split("@")[0].replace(/[^a-z]/g, "");
  const mine = pool.find((x) => (last && local(x).includes(norm(last))) || (first && local(x) === norm(first)));
  const pick = mine ?? [...pool].sort((a, b) => rank(a) - rank(b))[0];
  if (!pick) {
    e.steps.push(`No email on ${e.domain}'s website (home, contact, about and privacy pages${r.costUsd ? "" : ", free check"}).`);
    return false;
  }
  const kind = mine ? "person" : "inbox";
  Object.assign(e, { email: pick, email_score: null, email_status: null, email_kind: kind, email_outcome: mine ? "found" : "inbox", inbox_checked: true, inbox_domain: e.domain });
  e.steps.push(`Found ${pick} on ${e.domain}'s website${kind === "inbox" ? " (company inbox)" : ""}.`);
  return true;
}

/** A LinkedIn link they posted themselves (bio, website): free, so Enrich keeps it. */
function takeFreeLinkedIn(e: Enrichment, texts: (string | null | undefined)[], say = true) {
  if (e.linkedin_url) return;
  for (const t of texts) {
    const url = linkedInIn(t);
    if (url) {
      Object.assign(e, { linkedin_url: url, linkedin_source: "profile", linkedin_outcome: "found" });
      if (say) e.steps.push(`LinkedIn: ${url} (linked from their profile).`);
      return;
    }
  }
}

function takeHunterLinkedIn(e: Enrichment, raw: string | null | undefined) {
  const url = normalizeLinkedIn(raw);
  if (url && !e.linkedin_url) Object.assign(e, { linkedin_url: url, linkedin_source: "hunter" });
}

/**
 * Finds their LinkedIn profile: a link they posted themselves (bio, website), the one Hunter returned with
 * the email, then People Data Labs (X profile + name + company), billed only on a match.
 */
async function lookupLinkedIn(
  e: Enrichment,
  who: { username: string; name: string | null; freeText: (string | null | undefined)[] },
  opts: { testing?: boolean; force?: boolean } = {},
) {
  takeFreeLinkedIn(e, who.freeText, false);
  if (e.linkedin_url) {
    e.linkedin_outcome = "found";
    e.steps.push(`LinkedIn: ${e.linkedin_url}${e.linkedin_source === "hunter" ? " (from Hunter)" : e.linkedin_source === "profile" ? " (linked from their profile)" : ""}.`);
    return;
  }
  const on = opts.testing ? Boolean(providers.linkedin) : linkedinLookupOn() && Boolean(providers.linkedin);
  if (!on) {
    e.linkedin_outcome = "off";
    if (!opts.testing) e.steps.push("LinkedIn lookup is off (LINKEDIN_LOOKUP).");
    return;
  }
  await setStep(e.account_id, e.business_id, "linkedin");
  const name = [e.first_name, e.last_name].filter(Boolean).join(" ") || cleanName(who.name);
  const r = await providers.linkedin!({ username: who.username, name, domain: e.domain && !NOT_COMPANY.test(e.domain) ? e.domain : null, company: e.company_name });
  if (r.charged) e.cost_usd += pdlUsd();
  if (r.url) {
    Object.assign(e, { linkedin_url: r.url, linkedin_source: "pdl", linkedin_outcome: "found" });
    e.steps.push(`LinkedIn: ${r.url} (People Data Labs${r.likelihood != null ? `, match ${r.likelihood}/10` : ""}).`);
  } else {
    e.linkedin_outcome = "not_found";
    e.steps.push("People Data Labs had no LinkedIn match (not charged).");
  }
}

/** Their X display name as a person's name, when it looks like one (two or more words, no emoji or company tags). */
function cleanName(raw: string | null): string | null {
  const parts = (raw ?? "").split(/[|@(•·,]/)[0].replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return parts.length >= 2 ? parts.join(" ") : null;
}

function rank(email: string) {
  const i = GENERIC_ORDER.indexOf(email.split("@")[0].toLowerCase());
  return i < 0 ? GENERIC_ORDER.length : i;
}

/**
 * The contact fields someone clicked for one lead (Find email, Find LinkedIn), each only if still missing.
 * A lead that hasn't been enriched gets the company step first, since the email needs their domain.
 */
export async function lookupFields(accountId: string, business: Business, fields: ContactField[], opts: { testing?: boolean } = {}): Promise<Enrichment> {
  const want = CONTACT_FIELDS.filter((f) => fields.includes(f));
  if (!want.length) throw new Error("Nothing to look up.");
  if (!opts.testing) {
    for (const f of want) {
      const off = fieldBlocked(f);
      if (off) throw new Error(off);
    }
  }
  const acc = await one<{ username: string; name: string | null; bio: string | null; website: string | null; protected: number; source: string }>(
    "SELECT username, name, bio, website, protected, source FROM accounts WHERE id = $1",
    [accountId],
  );
  if (!acc) throw new Error("Unknown lead.");
  if (acc.protected) throw new Error("Protected account: not looked up.");
  if (acc.source !== "live" && !opts.testing) throw new Error("Lookups only run on live leads.");
  const row = await one<{ data: string }>("SELECT data FROM enrichments WHERE account_id = $1 AND business_id = $2", [accountId, business.id]);
  let e = row ? (JSON.parse(row.data) as Enrichment) : null;
  const fieldsCost = want.reduce((sum, f) => sum + fieldWorstCase(f), 0);
  // Older runs stopped at "no website" before the company-site search existed: run it now.
  if (!e || e.status === "error" || (e.status === "no_website" && !e.domain_checked)) {
    await assertWithinBudget(estimateEnrichment().total + fieldsCost);
    e = await enrichLead(accountId, business, { ...opts, more: true });
    if (e.status === "error") {
      await setStepError(accountId, business.id, e.error ?? "Enrich failed.");
      return e;
    }
  } else {
    await assertWithinBudget(fieldsCost);
  }

  if (want.includes("email") && !e.email && emailLookupDone(e)) {
    e.steps.push(`Email already looked up at ${e.domain}: not searched again (nothing charged).`);
  } else if (want.includes("email") && !e.email) {
    if (!e.domain && e.website) e.domain = domainOf(e.website);
    if (!e.first_name || !e.last_name) {
      const parts = (acc.name ?? "").replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
      if (parts.length >= 2) [e.first_name, e.last_name] = [parts[0], parts[parts.length - 1]];
    }
    await setStep(accountId, business.id, "email");
    e.steps.push("You asked for their email:");
    const before = e.cost_usd;
    // Asked again after a miss: Hunter's guess of their address already failed, so go straight to the inbox.
    await lookupEmail(e, { inboxOnly: e.email_outcome === "not_found" || e.steps.some((st) => /Hunter (found no email|couldn't guess)/.test(st)) });
    if (e.cost_usd === before && !e.email) e.steps.push("Nothing charged.");
  }
  if (want.includes("linkedin") && !e.linkedin_url) {
    e.steps.push("You asked for their LinkedIn:");
    await lookupLinkedIn(e, { username: acc.username, name: acc.name, freeText: [acc.bio, acc.website] }, opts);
  }
  return await saveEnrichment(e);
}

/**
 * A paid email lookup already ran to the end for this lead (their address, Hunter's company list and their
 * website), so asking again would only spend money. A different company domain since then reopens it.
 */
export function emailLookupDone(e: Pick<Enrichment, "email" | "domain" | "inbox_checked" | "inbox_domain">) {
  if (e.email) return true;
  if (!e.inbox_checked) return false;
  return !e.inbox_domain || !e.domain || rootDomain(e.inbox_domain) === rootDomain(e.domain);
}

/** "Find email" for one lead. */
export const findEmailFor = (accountId: string, business: Business, opts: { testing?: boolean } = {}) => lookupFields(accountId, business, ["email"], opts);
/** "Find LinkedIn" for one lead. */
export const findLinkedInFor = (accountId: string, business: Business, opts: { testing?: boolean } = {}) => lookupFields(accountId, business, ["linkedin"], opts);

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
export type EnrichStep = "queued" | "crawl" | "rules" | "posts" | "email" | "linkedin" | "done" | `error:${string}`;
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

async function saveEnrichment(e: Enrichment, done = true): Promise<Enrichment> {
  if (done) await setStep(e.account_id, e.business_id, "done");
  await q(
    `INSERT INTO enrichments (account_id, business_id, data, status, total_score, email, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,${SQL_NOW})
     ON CONFLICT (account_id, business_id) DO UPDATE SET data=excluded.data, status=excluded.status,
       total_score=excluded.total_score, email=excluded.email, updated_at=excluded.updated_at`,
    [e.account_id, e.business_id, JSON.stringify(e), e.status, e.total_score, e.email],
  );
  return e;
}
