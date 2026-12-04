import "server-only";
import { q } from "./db";
import { SQL_NOW } from "./schema";
import { requireUser } from "./session";
import { activeBusiness, dataMode, listPosts, previewEngagementImport, saveBusiness, syncRecentPosts, type Business } from "./data";
import { budget } from "./costs";
import { env, gates } from "./config";
import { demoAiOn } from "./demo-ai";
import { estimateScoringCost } from "./scoring";
import { fieldsOf, proposeFromWebsite, PROPOSAL_ESTIMATE_USD } from "./icp-ai";
import { X_PRICING } from "./platforms/x/pricing";
import type { IcpFields } from "./icp-fields";
import { domainOf } from "./web";

/**
 * The guided first run for new accounts (/welcome): company website → AI-drafted business and ICP
 * → sync recent posts → suggest the first post to scan. Every step can be skipped; finishing or
 * skipping sets users.onboarded_at so it never shows again.
 */

/** Posts read on the first sync: the newest 20 keeps it cheap on a new account's small budget. */
export const FIRST_SYNC = 20;
/** Firecrawl reads one page of the site; a plain fetch is free. */
const SITE_READ_USD = () => (gates.enrichment() ? Number(process.env.FIRECRAWL_USD_PER_PAGE ?? "0.005") : 0);

export const aiAvailable = () => gates.autoQualification() || demoAiOn();

/** Worst case for drafting the ICP from the website (one page read plus one Claude call). */
export const draftEstimate = () => PROPOSAL_ESTIMATE_USD + SITE_READ_USD();

export async function syncEstimate() {
  const u = await requireUser();
  const unit = env.appOwner() && u.is_admin ? X_PRICING.ownedRead : X_PRICING.postRead;
  return FIRST_SYNC * (unit + X_PRICING.mediaRead);
}

export async function finishOnboarding() {
  await q(`UPDATE users SET onboarded_at = COALESCE(onboarded_at, ${SQL_NOW}) WHERE id = $1`, [(await requireUser()).id]);
}

/** "acme.com" → "Acme": a starting name the person can change. */
export function nameFromWebsite(url: string | null): string | null {
  const host = url ? domainOf(/^https?:\/\//i.test(url) ? url : `https://${url}`) : null;
  const label = host?.split(".")[0];
  return label ? label.charAt(0).toUpperCase() + label.slice(1) : null;
}

const cleanUrl = (s: string) => {
  const t = s.trim();
  if (!t) return null;
  const full = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  if (!domainOf(full)?.includes(".")) throw new Error("That doesn't look like a website address.");
  return full;
};

/** Stores the name and website on the active business, then (if AI is on) drafts every ICP field from the site. */
export async function draftFromWebsite(name: string, website: string): Promise<{ fields: IcpFields; summary: string | null; costUsd: number }> {
  const b = await activeBusiness();
  const url = cleanUrl(website);
  if (!url) throw new Error("Add your company website, or skip this step.");
  const n = name.trim() || nameFromWebsite(url) || b.name;
  await saveBusiness({ ...b, name: n, website: url });
  const current = fieldsOf(b);
  if (!aiAvailable()) return { fields: current, summary: null, costUsd: 0 };
  const p = await proposeFromWebsite({ name: n, website: url }, current);
  const fields = { ...current };
  for (const c of p.changes) fields[c.field] = c.value;
  return { fields, summary: p.summary, costUsd: p.costUsd };
}

const list = (s: string) =>
  s
    .split("\n")
    .map((x) => x.replace(/^[-•*]\s*/, "").trim())
    .filter(Boolean);

/** Saves the reviewed draft to the active business. Fields the first-run screen doesn't show are kept as drafted. */
export async function saveDraft(name: string, website: string, f: IcpFields) {
  const b = await activeBusiness();
  const text = (k: keyof IcpFields) => String(f[k] ?? "").trim().slice(0, 8000) || null;
  const next: Business = {
    ...b,
    name: name.trim() || b.name,
    website: cleanUrl(website) ?? b.website,
    product_description: text("product_description"),
    icp: text("icp"),
    industries: list(f.industries ?? ""),
    buyer_roles: list(f.buyer_roles ?? ""),
    secondary_relationships: list(f.secondary_relationships ?? ""),
    exclusions: text("exclusions"),
    enrich_rules: text("enrich_rules"),
    enrich_keywords: text("enrich_keywords"),
    // Drafted enrichment rules need a pass mark to be useful; 8 matches the example business.
    enrich_threshold: b.enrich_threshold ?? (text("enrich_rules") ? 8 : null),
    enrich_keyword_points: b.enrich_keyword_points ?? (text("enrich_keywords") ? 3 : null),
  };
  await saveBusiness(next);
}

export interface FirstPost {
  id: string;
  text: string;
  url: string | null;
  createdAt: string;
  likes: number;
  replies: number;
  reposts: number;
  views: number | null;
  /** Worst-case cost to scan it (X reads) and score everyone (Claude). */
  scanUsd: number;
  fits: boolean;
}

/**
 * Up to three posts worth scanning first: the most engagement that still fits the remaining budget
 * (a new account starts with $2), with replies counting extra since they say the most about a person.
 */
export async function suggestFirstPosts(): Promise<{ posts: FirstPost[]; total: number; remaining: number }> {
  const biz = await activeBusiness();
  const rows = await listPosts(biz.id, await dataMode());
  const { remaining } = await budget();
  const ai = aiAvailable();
  const scored = rows.map((p) => {
    const est = previewEngagementImport(p);
    const people = est.lines.reduce((s, l) => s + l.userReads, 0);
    const scanUsd = est.total + (ai ? estimateScoringCost(people) : 0);
    return {
      post: {
        id: p.id,
        text: p.text,
        url: p.source === "live" ? p.url : null,
        createdAt: p.created_at,
        likes: p.likes,
        replies: p.replies,
        reposts: p.reposts + p.quotes,
        views: p.impressions,
        scanUsd,
        fits: scanUsd <= remaining,
      } satisfies FirstPost,
      weight: p.likes + 3 * p.replies + 2 * (p.reposts + p.quotes),
    };
  });
  const engaged = scored.filter((s) => s.weight > 0);
  engaged.sort((a, b) => Number(b.post.fits) - Number(a.post.fits) || b.weight - a.weight);
  return { posts: engaged.slice(0, 3).map((s) => s.post), total: rows.length, remaining };
}

/** First sync: the newest posts, then the suggestions. */
export async function firstSync() {
  const n = await syncRecentPosts(FIRST_SYNC);
  return { synced: n, ...(await suggestFirstPosts()) };
}
