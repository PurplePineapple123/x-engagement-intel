import "server-only";
import { one, q, tx } from "./db";
import { SQL_NOW } from "./schema";
import { dataMode, source, upsertAccount, type DataMode } from "./data";
import { competitorFollowersToScore, estimateScoringCost, scoringAvailable } from "./scoring";
import { scoreCompetitorFollowersAllBrands } from "./brands";
import { snapshotBalance } from "./platforms/x/balance";
import { X_PRICING } from "./platforms/x/pricing";
import { requireUser, runAsUser } from "./session";
import type { PlatformProfile } from "./platforms/types";

/**
 * New followers of a tracked competitor, as leads. A big account has tens of thousands of followers, so the app
 * never reads them all: it tracks who follows from now on.
 *
 * - Starting reads only the competitor's newest N followers (20 to 100). They're recent followers, so they're
 *   kept as leads, marked as following "before tracking started" because their follow date is unknown.
 * - Each later check reads a small first page (20) and stops at the first page that holds someone already
 *   seen. X lists followers newest first, so everyone after that is older. It never reads more than the
 *   competitor's cap per check; a burst bigger than the cap is cut off there and the rest are skipped.
 * - Everyone found is scored with a "follows @competitor" context and joins All leads "via @handle".
 */
export const COMPETITOR_FOLLOWERS = {
  startOptions: [20, 50, 100],
  startDefault: 50,
  capOptions: [50, 100, 250],
  capDefault: 100,
  firstPage: 20,
  page: 100,
  everyHours: 24,
} as const;

const H = 3_600_000;
const RUN_STALE_MS = 10 * 60_000;
const me = async () => (await requireUser()).id;
const unit = () => X_PRICING.followerRead;

export interface CompetitorFollowerStatus {
  competitorId: number;
  username: string;
  mode: DataMode;
  started: boolean;
  startedAt: string | null;
  total: number;
  newThisWeek: number;
  newQualifiedThisWeek: number;
  daily: boolean;
  cap: number;
  nextAt: string | null;
  lastAt: string | null;
  lastNote: string | null;
  unscored: number;
  aiOn: boolean;
  running: boolean;
  runDone: number;
  runError: string | null;
  unit: number;
}

interface CompRow {
  id: number;
  owner_id: string;
  platform_user_id: string;
  username: string;
  source: DataMode;
  fw_started_at: string | null;
  fw_daily: number;
  fw_cap: number;
  fw_next_at: string | null;
  fw_last_at: string | null;
  fw_last_note: string | null;
  fw_running_at: string | null;
  fw_run_done: number | null;
  fw_run_error: string | null;
}

async function competitor(competitorId: number, owner: string) {
  const c = await one<CompRow>("SELECT * FROM competitors WHERE id = $1 AND owner_id = $2", [competitorId, owner]);
  if (!c) throw new Error("Unknown competitor.");
  return c;
}

const isRunning = (c: CompRow, now = new Date()) => Boolean(c.fw_running_at && c.fw_running_at >= new Date(now.getTime() - RUN_STALE_MS).toISOString());

export async function competitorFollowerStatus(competitorId: number, businessId: number): Promise<CompetitorFollowerStatus> {
  const owner = await me();
  const c = await competitor(competitorId, owner);
  const weekAgo = new Date(Date.now() - 7 * 24 * H).toISOString();
  const n = await one<{ total: number; new_week: number; q_week: number }>(
    `SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE cf.baseline = 0 AND cf.first_seen_at >= $2)::int AS new_week,
       COUNT(*) FILTER (WHERE cf.baseline = 0 AND cf.first_seen_at >= $2 AND COALESCE(s.user_verdict, s.verdict) = 'qualified')::int AS q_week
     FROM competitor_follows cf LEFT JOIN ai_scores s ON s.account_id = cf.account_id AND s.business_id = $3
     WHERE cf.competitor_id = $1`,
    [c.id, weekAgo, businessId],
  );
  const aiOn = scoringAvailable();
  const running = isRunning(c);
  return {
    competitorId: c.id,
    username: c.username,
    mode: c.source,
    started: Boolean(c.fw_started_at),
    startedAt: c.fw_started_at,
    total: n?.total ?? 0,
    newThisWeek: n?.new_week ?? 0,
    newQualifiedThisWeek: n?.q_week ?? 0,
    daily: Boolean(c.fw_daily),
    cap: c.fw_cap,
    nextAt: c.fw_next_at,
    lastAt: c.fw_last_at,
    lastNote: c.fw_last_note,
    unscored: aiOn ? (await competitorFollowersToScore(owner, businessId, c.source, c.id)).length : 0,
    aiOn,
    running,
    runDone: c.fw_run_done ?? 0,
    runError: running ? null : c.fw_run_error,
    unit: c.source === "live" ? unit() : 0,
  };
}

/**
 * Cost shown before reading. Starting: exactly `start` follower reads plus scoring them. A daily check: a quiet
 * day reads one page of 20; the most it can read is the cap.
 */
export function estimateCompetitorFollowers(args: { start?: number; cap: number; unit: number; ai: boolean; brands?: number }) {
  const scoring = (n: number) => (args.ai ? estimateScoringCost(n) * (args.brands ?? 1) : 0);
  if (args.start) {
    const x = args.start * args.unit;
    return { typical: x + scoring(args.start), worst: x + scoring(args.start) };
  }
  const reads = COMPETITOR_FOLLOWERS.firstPage;
  return {
    typical: reads * args.unit + scoring(5),
    worst: args.cap * args.unit + scoring(args.cap),
    perMonth: 30 * (reads * args.unit + scoring(5)),
  };
}

export interface CompetitorFollowerCheck {
  read: number;
  newFollowers: number;
  first: boolean;
  capped: boolean;
  scored: number;
}

/** Reads a competitor's newest followers, stores anyone new, then scores whoever needs a verdict. */
export async function checkCompetitorFollowers(
  competitorId: number,
  opts: { start?: number; onProgress?: (done: number) => Promise<void> } = {},
): Promise<CompetitorFollowerCheck> {
  const owner = await me();
  const mode = await dataMode();
  const c = await competitor(competitorId, owner);
  if (c.source !== mode) throw new Error("Switch back to the data mode you added this competitor in.");
  const first = !c.fw_started_at;
  const cap = first
    ? COMPETITOR_FOLLOWERS.startOptions.includes(opts.start as never)
      ? opts.start!
      : COMPETITOR_FOLLOWERS.startDefault
    : Math.max(1, c.fw_cap);
  // House accounts aren't leads: the competitors you track and you.
  const house = new Set(
    (await q<{ platform_user_id: string }>("SELECT platform_user_id FROM competitors WHERE owner_id = $1", [owner])).map((r) => r.platform_user_id),
  );
  house.add(owner);

  const src = await source();
  if (mode === "live") await snapshotBalance("before competitor follower check", { force: true });
  let read = 0;
  let added = 0;
  let token: string | undefined;
  let capped = false;
  let size = first ? Math.min(cap, COMPETITOR_FOLLOWERS.page) : Math.min(cap, COMPETITOR_FOLLOWERS.firstPage);
  try {
    while (read < cap) {
      const page = await src.followersOf({ platformUserId: c.platform_user_id, username: c.username }, Math.min(size, cap - read), token);
      read += page.profiles.length;
      const { fresh, sawKnown } = await store(c.id, page.profiles.filter((p) => !house.has(p.platformUserId)), mode, first);
      added += fresh;
      await opts.onProgress?.(read);
      token = page.nextToken;
      // Later checks stop at the first page that reaches people already seen: everyone after them is older.
      if (!token || (!first && sawKnown) || !page.profiles.length) break;
      size = COMPETITOR_FOLLOWERS.page;
    }
    capped = !first && read >= cap && Boolean(token);
  } finally {
    if (mode === "live") await snapshotBalance("after competitor follower check", { force: true });
  }

  let scored = 0;
  if (scoringAvailable()) {
    scored = (await scoreCompetitorFollowersAllBrands(owner, mode, c.id)).scored;
  }
  const note = first ? `Started with their newest ${read}.` : capped ? `${added} new; stopped at the cap of ${cap}.` : `${added} new.`;
  await q(
    `UPDATE competitors SET fw_last_at = ${SQL_NOW}, fw_last_note = $2, fw_started_at = COALESCE(fw_started_at, ${SQL_NOW}) WHERE id = $1`,
    [c.id, note],
  );
  return { read, newFollowers: first ? 0 : added, first, capped, scored };
}

/** Stores one page. Returns how many were new and whether the page reached someone already seen. */
async function store(competitorId: number, profiles: PlatformProfile[], mode: DataMode, baseline: boolean) {
  if (!profiles.length) return { fresh: 0, sawKnown: false };
  const ids = profiles.map((p) => `x:${p.platformUserId}`);
  const seen = new Set(
    (
      await q<{ account_id: string }>("SELECT account_id FROM competitor_follows WHERE competitor_id = $1 AND account_id = ANY($2::text[])", [
        competitorId,
        ids,
      ])
    ).map((r) => r.account_id),
  );
  let fresh = 0;
  await tx(async (t) => {
    for (const p of profiles) {
      await upsertAccount(t, p, mode);
      if (seen.has(`x:${p.platformUserId}`)) continue;
      await t.query(
        `INSERT INTO competitor_follows (competitor_id, account_id, first_seen_at, baseline) VALUES ($1, $2, ${SQL_NOW}, $3) ON CONFLICT DO NOTHING`,
        [competitorId, `x:${p.platformUserId}`, baseline ? 1 : 0],
      );
      fresh++;
    }
  });
  return { fresh, sawKnown: seen.size > 0 };
}

// ---------- background runs ----------

/** Marks a run as started. False when one is already going for this competitor. */
export async function claimCompetitorFollowerRun(competitorId: number, owner: string, now = new Date()) {
  const r = await one<{ id: number }>(
    `UPDATE competitors SET fw_running_at = $3, fw_run_done = 0, fw_run_error = NULL
     WHERE id = $1 AND owner_id = $2 AND (fw_running_at IS NULL OR fw_running_at < $4) RETURNING id`,
    [competitorId, owner, now.toISOString(), new Date(now.getTime() - RUN_STALE_MS).toISOString()],
  );
  return Boolean(r);
}

async function finishRun(competitorId: number, error: string | null) {
  await q("UPDATE competitors SET fw_running_at = NULL, fw_run_error = $2 WHERE id = $1", [competitorId, error?.slice(0, 500) ?? null]);
}

const progress = (competitorId: number) => async (done: number) => {
  await q("UPDATE competitors SET fw_run_done = $2 WHERE id = $1", [competitorId, done]);
};

/** The body of a background run, once claimed. */
export async function runCompetitorFollowerJob(competitorId: number, opts: { start?: number } = {}) {
  try {
    await checkCompetitorFollowers(competitorId, { start: opts.start, onProgress: progress(competitorId) });
    await finishRun(competitorId, null);
  } catch (err) {
    await finishRun(competitorId, err instanceof Error ? err.message : String(err));
  }
}

// ---------- daily checks ----------

/** Turns the daily check on or off and sets the cap per check. Turning it on schedules a check a day after the last. */
export async function setCompetitorFollowerDaily(competitorId: number, on: boolean, cap?: number) {
  const owner = await me();
  const c = await competitor(competitorId, owner);
  const next = on ? nextCheck(c.fw_last_at) : null;
  const newCap = COMPETITOR_FOLLOWERS.capOptions.includes(cap as never) ? cap! : c.fw_cap;
  await q("UPDATE competitors SET fw_daily = $2, fw_next_at = $3, fw_cap = $4 WHERE id = $1", [c.id, on ? 1 : 0, next, newCap]);
  return next;
}

export function nextCheck(lastAt: string | null, now = new Date()) {
  const due = lastAt ? new Date(new Date(lastAt).getTime() + COMPETITOR_FOLLOWERS.everyHours * H) : now;
  return (due < now ? now : due).toISOString();
}

/** Runs every competitor follower check that is due. Called by the hourly cron. */
export async function runDueCompetitorFollowerChecks(now = new Date(), limit = 30) {
  const due = await q<{ id: number; owner_id: string; username: string }>(
    "SELECT id, owner_id, username FROM competitors WHERE fw_daily = 1 AND fw_started_at IS NOT NULL AND fw_next_at <= $1 ORDER BY fw_next_at LIMIT $2",
    [now.toISOString(), limit],
  );
  const results: { competitor: string; ok: boolean; note: string }[] = [];
  for (const d of due) {
    if (!(await claimCompetitorFollowerRun(d.id, d.owner_id, now))) continue;
    let ok = true;
    let keepOn = true;
    let note: string;
    try {
      const r = await runAsUser(d.owner_id, () => checkCompetitorFollowers(d.id, { onProgress: progress(d.id) }));
      note = `${r.newFollowers} new, scored ${r.scored}.`;
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
      // Out of budget, missing permission or wrong mode: stop rather than fail every day.
      if (/budget|spending limit|follows\.read|not connected|disabled|data mode/i.test(note)) keepOn = false;
      await q("UPDATE competitors SET fw_last_note = $2 WHERE id = $1", [d.id, note.slice(0, 500)]);
    }
    await finishRun(d.id, null);
    await q("UPDATE competitors SET fw_daily = $2, fw_next_at = $3 WHERE id = $1", [
      d.id,
      keepOn ? 1 : 0,
      keepOn ? new Date(now.getTime() + COMPETITOR_FOLLOWERS.everyHours * H).toISOString() : null,
    ]);
    results.push({ competitor: d.username, ok, note });
  }
  return results;
}
