import { q, one } from "./db";
import { SQL_NOW } from "./schema";
import { COMP_FOLLOW_SQL, REMOVED_SQL, dataMode, listBusinesses, type Business, type DataMode } from "./data";
import { assertWithinBudget } from "./costs";
import { estimateScoringCost, scoreCompetitorFollowers, scoreFollowers, scorePost, scoringAvailable } from "./scoring";

/**
 * Several businesses ("brands") share one X audience. Every lead is scored for each business that has an
 * ICP, so switching the active one is instant and the list can say who fits another brand too.
 * The active business is always scored (even with a blank ICP), and comes first.
 */
export async function scoringBusinesses(): Promise<Business[]> {
  const all = await listBusinesses();
  const active = all.find((b) => b.is_active) ?? all[0];
  return [active, ...all.filter((b) => b.id !== active.id && b.icp?.trim())];
}

/** How many businesses a new lead gets scored for: multiplies the AI part of cost estimates. */
export async function scoringBrandCount() {
  return (await scoringBusinesses()).length;
}

type Progress = (done: number, total: number) => Promise<void>;

/** Runs one scoring job per business, adding up progress (later businesses extend the total) and cost. */
async function forEachBrand(job: (b: Business, onProgress?: Progress) => Promise<{ scored: number; costUsd: number }>, onProgress?: Progress) {
  let scored = 0;
  let costUsd = 0;
  let offset = 0;
  for (const b of await scoringBusinesses()) {
    let last = 0;
    const r = await job(
      b,
      onProgress &&
        (async (done, total) => {
          last = total;
          await onProgress(offset + done, offset + total);
        }),
    );
    offset += last;
    scored += r.scored;
    costUsd += r.costUsd;
  }
  return { scored, costUsd };
}

export function scorePostAllBrands(postId: string, opts: { rescore?: boolean; onProgress?: Progress } = {}) {
  return forEachBrand((b, onProgress) => scorePost(postId, b, { rescore: opts.rescore, onProgress }), opts.onProgress);
}

export function scoreFollowersAllBrands(owner: string, mode: DataMode) {
  return forEachBrand((b) => scoreFollowers(owner, b, mode));
}

export function scoreCompetitorFollowersAllBrands(owner: string, mode: DataMode, competitorId: number) {
  return forEachBrand((b, onProgress) => scoreCompetitorFollowers(owner, b, mode, competitorId, { onProgress }));
}

/** Leads (engaged with your or a tracked competitor's posts, follow you, or follow a competitor) with no verdict for this business. */
const UNSCORED_SQL = `FROM accounts a
  WHERE a.source = $3 AND a.protected = 0 AND NOT ${REMOVED_SQL("a.id", "$1")}
    AND NOT EXISTS (SELECT 1 FROM ai_scores s WHERE s.account_id = a.id AND s.business_id = $2)
    AND (EXISTS (SELECT 1 FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $1 WHERE e.account_id = a.id)
      OR EXISTS (SELECT 1 FROM follows f WHERE f.owner_id = $1 AND f.account_id = a.id)
      OR ${COMP_FOLLOW_SQL("a.id", "$1")})`;

export async function unscoredCount(owner: string, businessId: number, mode: DataMode) {
  const r = await one<{ n: number }>(`SELECT COUNT(*)::int AS n ${UNSCORED_SQL}`, [owner, businessId, mode]);
  return r?.n ?? 0;
}

export interface BrandSummary {
  id: number;
  name: string;
  active: boolean;
  /** Has an ICP, so new leads are scored for it. */
  scored: boolean;
  qualified: number;
}

/** Each business with how many leads it rates Qualified (your correction wins), for the brand switcher. */
export async function brandSummaries(owner: string, mode: DataMode): Promise<BrandSummary[]> {
  const all = await listBusinesses();
  const counts = await q<{ business_id: number; n: number }>(
    `SELECT s.business_id, COUNT(*)::int AS n FROM ai_scores s
     JOIN businesses b ON b.id = s.business_id AND b.owner_id = $1
     JOIN accounts a ON a.id = s.account_id AND a.source = $2
     WHERE COALESCE(s.user_verdict, s.verdict) = 'qualified' AND NOT ${REMOVED_SQL("s.account_id", "$1")}
     GROUP BY s.business_id`,
    [owner, mode],
  );
  const by = new Map(counts.map((c) => [c.business_id, c.n]));
  const activeId = (all.find((b) => b.is_active) ?? all[0]).id;
  return all.map((b) => ({ id: b.id, name: b.name, active: b.id === activeId, scored: b.id === activeId || Boolean(b.icp?.trim()), qualified: by.get(b.id) ?? 0 }));
}

// ---------- catching a business up on leads found before it existed (or before it had an ICP) ----------

/** A catch-up run is taken as stuck after this long (the function has a 300s limit). */
const STALE_MIN = 10;

export interface CatchUp {
  businessId: number;
  name: string;
  unscored: number;
  estimate: number;
  running: boolean;
  error: string | null;
}

export async function catchUpState(owner: string, business: Business, mode?: DataMode): Promise<CatchUp | null> {
  if (!scoringAvailable()) return null;
  const m = mode ?? (await dataMode());
  const r = await one<{ running: number; error: string | null }>(
    `SELECT (score_run_at IS NOT NULL AND score_run_at::timestamptz > now() - interval '${STALE_MIN} minutes')::int AS running, score_run_error AS error
     FROM businesses WHERE id = $1 AND owner_id = $2`,
    [business.id, owner],
  );
  const unscored = await unscoredCount(owner, business.id, m);
  return { businessId: business.id, name: business.name, unscored, estimate: estimateScoringCost(unscored), running: Boolean(r?.running), error: r?.error ?? null };
}

/** Marks a catch-up as running; false when one already is. */
export async function claimCatchUp(owner: string, businessId: number) {
  const rows = await q<{ id: number }>(
    `UPDATE businesses SET score_run_at = ${SQL_NOW}, score_run_error = NULL
     WHERE id = $1 AND owner_id = $2 AND (score_run_at IS NULL OR score_run_at::timestamptz < now() - interval '${STALE_MIN} minutes')
     RETURNING id`,
    [businessId, owner],
  );
  return rows.length > 0;
}

/**
 * Scores everyone who has no verdict for this business: engagers post by post (so competitor posts keep their
 * context), then your followers, then each competitor's followers. Never throws; the error is kept for the banner.
 */
export async function runCatchUp(owner: string, businessId: number) {
  let error: string | null = null;
  try {
    const mode = await dataMode();
    const business = (await listBusinesses()).find((b) => b.id === businessId);
    if (!business) throw new Error("Unknown business.");
    const n = await unscoredCount(owner, businessId, mode);
    if (mode === "live" && n) await assertWithinBudget(estimateScoringCost(n));
    const posts = await q<{ id: string }>(
      `SELECT DISTINCT p.id FROM posts p JOIN engagements e ON e.post_id = p.id
       JOIN accounts a ON a.id = e.account_id AND a.source = $3 AND a.protected = 0
       WHERE p.owner_id = $1 AND NOT EXISTS (SELECT 1 FROM ai_scores s WHERE s.account_id = e.account_id AND s.business_id = $2)`,
      [owner, businessId, mode],
    );
    for (const p of posts) await scorePost(p.id, business);
    await scoreFollowers(owner, business, mode, 100000);
    const comps = await q<{ id: number }>("SELECT id FROM competitors WHERE owner_id = $1 AND source = $2", [owner, mode]);
    for (const c of comps) await scoreCompetitorFollowers(owner, business, mode, c.id);
  } catch (err) {
    error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
  }
  await q("UPDATE businesses SET score_run_at = NULL, score_run_error = $3 WHERE id = $1 AND owner_id = $2", [businessId, owner, error]);
}
