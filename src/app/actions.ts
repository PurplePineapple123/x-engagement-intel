"use server";

import { revalidatePath } from "next/cache";
import {
  activeBusiness,
  addOutcome,
  addPostByUrl,
  assertOwnPost,
  listBusinesses,
  purgeXData,
  removeOutcome,
  resetSynthetic,
  saveBusiness,
  deleteBusiness,
  setActiveBusiness,
  setReview,
  syncRecentPosts,
  syncOlderPosts,
  backfillPostMedia,
  markLeadsSeen,
  removeLeads,
  refreshCompetitorPosts,
  setCompetitorPostsDaily,
  removedLeadCount,
  restoreLeads,
  setResurfaceRemoved,
  addCompetitor,
  removeCompetitor,
  setCompetitorCompany,
  renameCompetitorGroup,
  syncCompetitorPosts,
} from "@/lib/data";
import { disconnect } from "@/lib/platforms/x/oauth";
import { setCompetitorFollowerDaily } from "@/lib/competitor-followers";
import { OLDER_PAGE, SYNC_RANGES, type SyncRange } from "@/lib/sync-ranges";
import { q } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { previewIcp, rescoreBusiness, scorePost, setUserVerdict, type Flip, type Verdict } from "@/lib/scoring";
import { proposeEdit, proposeFromWebsite, proposeRecalibration } from "@/lib/icp-ai";
import { ICP_FIELDS, type IcpFields, type IcpProposal } from "@/lib/icp-fields";
import type { Business } from "@/lib/data";
import { setMonitor, setOwnAuto } from "@/lib/monitor";
import { setFollowerDaily } from "@/lib/followers";
import { addSuggestion, dismissSuggestion, findCompetitors, trackSuggestions, type CompetitorSuggestion } from "@/lib/competitor-ai";
import { draftFromWebsite, finishOnboarding, firstSync, saveDraft, type FirstPost } from "@/lib/onboarding";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

async function run(fn: () => Promise<string | void> | string | void): Promise<ActionResult> {
  try {
    const message = (await fn()) ?? undefined;
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function syncPostsAction(range: SyncRange = "latest"): Promise<ActionResult> {
  return run(async () => {
    const r = SYNC_RANGES[range] ?? SYNC_RANGES.latest;
    const since = r.days ? new Date(Date.now() - r.days * 86_400_000) : undefined;
    const n = await syncRecentPosts(r.limit, since);
    return `Synced ${n} post${n === 1 ? "" : "s"}${r.days ? ` from the ${r.label.toLowerCase()}` : ""}.`;
  });
}

export async function backfillMediaAction(): Promise<ActionResult> {
  return run(async () => {
    const n = await backfillPostMedia();
    return n ? `Loaded images for ${n} posts.` : undefined;
  });
}

export async function syncOlderPostsAction(): Promise<ActionResult> {
  return run(async () => {
    const n = await syncOlderPosts(OLDER_PAGE);
    return n ? `Synced ${n} older post${n === 1 ? "" : "s"}.` : "No older posts found.";
  });
}

/** "Check a post": adds the post (or finds it if it's already here) and returns its id so the UI can open it. */
export async function checkPostAction(url: string): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  try {
    const id = await addPostByUrl(url);
    revalidatePath("/", "layout");
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function scorePostAction(postId: string, rescore = false): Promise<ActionResult> {
  return run(async () => {
    await assertOwnPost(postId);
    const s = await scorePost(postId, await activeBusiness(), { rescore });
    return `Scored ${s.scored} people ($${s.costUsd.toFixed(3)}).`;
  });
}

export async function userVerdictAction(accountId: string, verdict: Verdict | null): Promise<ActionResult> {
  return run(async () => setUserVerdict(accountId, (await activeBusiness()).id, verdict));
}

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** Removes leads for good (until restored): hidden everywhere, skipped on rescans and by AI scoring. */
export async function removeLeadsAction(accountIds: string[]): Promise<ActionResult> {
  return run(async () => {
    const ids = accountIds.slice(0, 5000);
    const n = await removeLeads(ids);
    // Nothing removed and nobody was already removed: don't report a removal that didn't happen.
    if (n === 0 && ids.length && (await removedLeadCount(ids)) === 0) throw new Error("Couldn't archive them.");
    return `Archived ${people(n)}.`;
  });
}

export async function restoreLeadsAction(accountIds: string[]): Promise<ActionResult> {
  return run(async () => `Restored ${people(await restoreLeads(accountIds.slice(0, 5000)))}.`);
}

export async function setResurfaceRemovedAction(on: boolean): Promise<ActionResult> {
  return run(() => setResurfaceRemoved(on));
}

export async function setReviewAction(
  accountId: string,
  patch: { classification?: string | null; status?: string; notes?: string },
): Promise<ActionResult> {
  return run(async () => setReview(accountId, (await activeBusiness()).id, patch));
}

export async function outcomeAction(accountId: string, kind: "conversation" | "opportunity", delta: 1 | -1): Promise<ActionResult> {
  return run(async () => {
    const id = (await activeBusiness()).id;
    await (delta > 0 ? addOutcome(accountId, id, kind) : removeOutcome(accountId, id, kind));
  });
}

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

const num = (v: FormDataEntryValue | null) => {
  const s = String(v ?? "").trim();
  return s === "" || !Number.isFinite(Number(s)) ? null : Number(s);
};

/** "Find email" on one enriched lead: Hunter's name lookup, then its domain search (person or company inbox). */
export async function saveBusinessAction(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = Number(form.get("id")) || null;
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new Error("Company name is required.");
    const newId = await saveBusiness({
      id,
      name,
      website: String(form.get("website") ?? "").trim() || null,
      product_description: String(form.get("product_description") ?? "").trim() || null,
      icp: String(form.get("icp") ?? "").trim() || null,
      industries: list(form.get("industries")),
      buyer_roles: list(form.get("buyer_roles")),
      secondary_relationships: list(form.get("secondary_relationships")),
      exclusions: String(form.get("exclusions") ?? "").trim() || null,
      enrich_rules: String(form.get("enrich_rules") ?? "").trim() || null,
      enrich_threshold: num(form.get("enrich_threshold")),
      enrich_keywords: String(form.get("enrich_keywords") ?? "").trim() || null,
      enrich_keyword_points: num(form.get("enrich_keyword_points")),
    });
    if (!id) await setActiveBusiness(newId);
    return "Saved.";
  });
}

// ---------- ICP with AI ----------

async function ownBusiness(id: number | null): Promise<Business | null> {
  if (!id) return null;
  const b = (await listBusinesses()).find((x) => x.id === id);
  if (!b) throw new Error("Unknown business.");
  return b;
}

const cleanFields = (f: IcpFields): IcpFields =>
  Object.fromEntries(ICP_FIELDS.map(({ key }) => [key, String(f?.[key] ?? "").slice(0, 8000)])) as IcpFields;

/**
 * Asks Claude for a proposal. `fields` is the form as it is now (saved or not), so edits stack on
 * unsaved work. Nothing is saved: the person accepts or rejects the proposal in the form.
 */
export async function proposeIcpAction(args: {
  kind: IcpProposal["source"];
  businessId: number | null;
  name: string;
  website: string;
  fields: IcpFields;
  instruction?: string;
}): Promise<{ ok: true; proposal: IcpProposal } | { ok: false; error: string }> {
  try {
    const b = await ownBusiness(args.businessId);
    const fields = cleanFields(args.fields);
    const meta = { name: args.name.trim() || b?.name || "", website: args.website.trim() || null };
    let proposal: IcpProposal;
    if (args.kind === "edit") proposal = await proposeEdit(meta, fields, args.instruction ?? "");
    else if (args.kind === "website") proposal = await proposeFromWebsite(meta, fields);
    else {
      if (!b) throw new Error("Save this business first.");
      proposal = await proposeRecalibration(b, (await requireUser()).id, fields);
    }
    return { ok: true, proposal };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

const lines = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .filter(Boolean);

/** Dry-runs the scorer with the ICP as it is in the form, on people already scored. Saves nothing. */
export async function previewIcpAction(
  businessId: number,
  fields: IcpFields,
): Promise<{ ok: true; tested: number; reviewed: number; agreeBefore: number; agreeAfter: number; flips: Flip[]; costUsd: number } | { ok: false; error: string }> {
  try {
    const b = (await ownBusiness(businessId))!;
    const f = cleanFields(fields);
    const draft: Business = {
      ...b,
      product_description: f.product_description || null,
      icp: f.icp || null,
      industries: lines(f.industries),
      buyer_roles: lines(f.buyer_roles),
      secondary_relationships: lines(f.secondary_relationships),
      exclusions: f.exclusions || null,
      enrich_rules: f.enrich_rules || null,
      enrich_keywords: f.enrich_keywords || null,
    };
    const r = await previewIcp(draft, (await requireUser()).id);
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Re-scores everyone this business has scored, with its saved ICP. */
export async function rescoreBusinessAction(businessId: number): Promise<ActionResult> {
  return run(async () => {
    const b = (await ownBusiness(businessId))!;
    const r = await rescoreBusiness(b, (await requireUser()).id);
    return `Re-scored ${r.scored} ${r.scored === 1 ? "person" : "people"} ($${r.costUsd.toFixed(2)}).`;
  });
}

export async function deleteBusinessAction(id: number): Promise<ActionResult> {
  return run(async () => {
    const was = (await ownBusiness(id))!;
    const active = await deleteBusiness(id);
    return was.is_active ? `Deleted ${was.name}. ${active} is now active.` : `Deleted ${was.name}.`;
  });
}

export async function setActiveBusinessAction(id: number): Promise<ActionResult> {
  return run(() => setActiveBusiness(id).then(() => undefined));
}

export async function disconnectAction(): Promise<ActionResult> {
  return run(async () => {
    const r = await disconnect();
    return r.revoked
      ? "Disconnected and revoked the token."
      : "Disconnected and deleted local tokens. Also remove the app at x.com → Settings → Security → Connected apps.";
  });
}

export async function purgeLiveDataAction(): Promise<ActionResult> {
  return run(async () => {
    await purgeXData("live");
    return "Deleted all stored live X posts, profiles, engagement and reviews.";
  });
}

export async function resetSyntheticAction(): Promise<ActionResult> {
  return run(async () => {
    await resetSynthetic();
    await syncRecentPosts(20);
    return "Synthetic data reset.";
  });
}

// ---------- users (admins only) ----------

async function requireAdmin() {
  const u = await requireUser();
  if (!u.is_admin) throw new Error("Only admins can manage users.");
  return u;
}

const handle = (v: string) => v.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//, "").split(/[/?]/)[0].toLowerCase();

export async function inviteAction(username: string): Promise<ActionResult> {
  return run(async () => {
    const u = await requireAdmin();
    const h = handle(username);
    if (!/^[a-z0-9_]{1,15}$/.test(h)) throw new Error("That doesn't look like an X handle.");
    await q("INSERT INTO invites (username, invited_by) VALUES ($1,$2) ON CONFLICT (username) DO NOTHING", [h, u.username]);
    return `Invited @${h}. They can now sign in with X.`;
  });
}

export async function uninviteAction(username: string): Promise<ActionResult> {
  return run(async () => {
    await requireAdmin();
    await q("DELETE FROM invites WHERE username = $1", [handle(username)]);
  });
}

/** Removes someone's access: their tokens and invite go; their data stays until purged. */
export async function removeUserAction(userId: string): Promise<ActionResult> {
  return run(async () => {
    const me = await requireAdmin();
    if (userId === me.id) throw new Error("You can't remove yourself.");
    // Block rather than delete: with open sign-up a deleted account could simply sign up again.
    const row = await q<{ username: string }>(
      "UPDATE users SET blocked = 1, access_token_enc = NULL, refresh_token_enc = NULL WHERE id = $1 AND is_admin = 0 RETURNING username",
      [userId],
    );
    if (row[0]) await q("DELETE FROM invites WHERE username = $1", [row[0].username.toLowerCase()]);
  });
}

export async function unblockUserAction(userId: string): Promise<ActionResult> {
  return run(async () => {
    await requireAdmin();
    await q("UPDATE users SET blocked = 0 WHERE id = $1", [userId]);
  });
}

export async function setUserBudgetAction(userId: string, usd: number | null): Promise<ActionResult> {
  return run(async () => {
    await requireAdmin();
    if (usd != null && !(usd >= 0 && usd <= 1000)) throw new Error("Budget must be between $0 and $1,000.");
    await q("UPDATE users SET budget_usd = $1 WHERE id = $2", [usd, userId]);
  });
}

/** Turns automatic re-scanning on or off for one of the user's posts. */
export async function setMonitorAction(postId: string, on: boolean): Promise<ActionResult> {
  return run(async () => {
    await assertOwnPost(postId);
    await setMonitor(postId, (await requireUser()).id, on);
    return on ? "Monitoring on. First check within the hour." : "Monitoring off.";
  });
}

export async function setFollowerDailyAction(on: boolean): Promise<ActionResult> {
  return run(async () => {
    await setFollowerDaily(on);
    return on ? "Checking your followers once a day." : "Daily follower check is off.";
  });
}

// ---------- competitors ----------

export async function setCompetitorFollowerDailyAction(competitorId: number, on: boolean, cap?: number): Promise<ActionResult> {
  return run(async () => {
    await setCompetitorFollowerDaily(competitorId, on, cap);
    return on ? "Checking for new followers once a day." : "Daily follower check is off.";
  });
}

export async function addCompetitorAction(handle: string, company: string): Promise<ActionResult & { id?: number }> {
  let id: number | undefined;
  const r = await run(async () => {
    const c = await addCompetitor(handle, company || null);
    id = c.id;
    return `Tracking @${c.username}. Loaded ${c.posts} recent post${c.posts === 1 ? "" : "s"}.`;
  });
  return { ...r, id };
}

export async function syncCompetitorPostsAction(competitorId: number, older = false): Promise<ActionResult> {
  return run(async () => {
    const n = await syncCompetitorPosts(competitorId, { older });
    if (older) return n ? `Loaded ${n} older post${n === 1 ? "" : "s"}.` : "No older posts found.";
    return n ? `${n} new post${n === 1 ? "" : "s"}.` : "No new posts.";
  });
}

/** "Refresh posts" on Competitors: every tracked account's newest posts. */
export async function refreshCompetitorPostsAction(): Promise<ActionResult> {
  return run(async () => {
    const r = await refreshCompetitorPosts();
    return r.fresh ? `${r.fresh} new post${r.fresh === 1 ? "" : "s"} from ${r.accounts} account${r.accounts === 1 ? "" : "s"}.` : "No new posts.";
  });
}

export async function setOwnAutoAction(on: boolean): Promise<ActionResult> {
  return run(async () => {
    const u = await requireUser();
    await setOwnAuto(u.id, Boolean(on));
    revalidatePath("/");
  });
}

export async function setCompetitorPostsDailyAction(on: boolean): Promise<ActionResult> {
  return run(() => setCompetitorPostsDaily(Boolean(on)));
}

export async function renameCompetitorGroupAction(ids: number[], company: string): Promise<ActionResult> {
  return run(async () => {
    await renameCompetitorGroup((Array.isArray(ids) ? ids : []).map(Number).slice(0, 50), String(company ?? ""));
    revalidatePath("/competitors");
  });
}

export async function setCompetitorCompanyAction(competitorId: number, company: string): Promise<ActionResult> {
  return run(() => setCompetitorCompany(competitorId, company || null));
}

export async function removeCompetitorAction(competitorId: number): Promise<ActionResult> {
  return run(async () => {
    await removeCompetitor(competitorId);
    return "Stopped tracking. Its posts and their engagement were removed.";
  });
}

/** "Suggest competitors" on the Competitors page: Claude + X lookups, cost shown on the button. */
export async function findCompetitorsAction(): Promise<ActionResult> {
  return run(async () => {
    const r = await findCompetitors();
    revalidatePath("/competitors");
    const n = r.suggestions.filter((s) => !s.tracked).length;
    return n ? `Found ${n} account${n === 1 ? "" : "s"} to consider.` : "No new competitors found.";
  });
}

export async function trackSuggestionsAction(picks: { id: number; company?: string }[]): Promise<ActionResult> {
  return run(async () => {
    const clean = (Array.isArray(picks) ? picks : []).filter((p) => Number.isInteger(p?.id)).map((p) => ({ id: p.id, company: typeof p.company === "string" ? p.company : undefined }));
    const n = await trackSuggestions(clean);
    revalidatePath("/competitors");
    return n ? `Tracking ${n} account${n === 1 ? "" : "s"}. Load their posts from Competitors when you're ready.` : "Nothing new to track.";
  });
}

export async function addSuggestionAction(handle: string, company: string): Promise<{ ok: true; suggestions: CompetitorSuggestion[] } | { ok: false; error: string }> {
  try {
    return { ok: true, suggestions: await addSuggestion(String(handle ?? "").slice(0, 200), String(company ?? "").slice(0, 120)) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function dismissSuggestionAction(id: number): Promise<ActionResult> {
  return run(async () => {
    await dismissSuggestion(Number(id));
    revalidatePath("/competitors");
  });
}

/** "Mark all seen" on the New view: everything found up to `at` (when the page loaded) stops being new. */
export async function markLeadsSeenAction(at?: string): Promise<ActionResult> {
  return run(async () => {
    await markLeadsSeen(at);
  });
}

// ---------- guided first run (/welcome) ----------

export async function onboardingDraftAction(
  name: string,
  website: string,
): Promise<{ ok: true; fields: IcpFields; summary: string | null; costUsd: number } | { ok: false; error: string }> {
  try {
    const r = await draftFromWebsite(String(name ?? "").slice(0, 200), String(website ?? "").slice(0, 500));
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function onboardingSaveAction(name: string, website: string, fields: IcpFields): Promise<ActionResult> {
  return run(() => saveDraft(String(name ?? "").slice(0, 200), String(website ?? "").slice(0, 500), cleanFields(fields)));
}

export async function onboardingSyncAction(): Promise<
  { ok: true; synced: number; total: number; remaining: number; posts: FirstPost[] } | { ok: false; error: string }
> {
  try {
    const r = await firstSync();
    revalidatePath("/", "layout");
    return { ok: true, ...r };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function finishOnboardingAction(): Promise<ActionResult> {
  return run(() => finishOnboarding());
}
