import "server-only";
import { one, q, tx } from "./db";
import { SQL_NOW } from "./schema";
import { env } from "./config";
import { activeBusiness, dataMode, source, upsertAccount, type DataMode } from "./data";
import { estimateScoringCost, followersToScore, scoringAvailable } from "./scoring";
import { scoreFollowersAllBrands } from "./brands";
import { snapshotBalance } from "./platforms/x/balance";
import { X_PRICING } from "./platforms/x/pricing";
import { hasFollowsScope } from "./platforms/x/live";
import { getConnection } from "./platforms/x/oauth";
import { requireUser, runAsUser } from "./session";
import type { PlatformProfile } from "./platforms/types";

/**
 * Followers as a lead signal. A check lists your followers newest first and diffs them against
 * everyone seen before: anyone unknown is a new follower, gets a "Followed you" signal, and is scored.
 *
 * - The first check only reads your newest N followers (default 100) so it can't run up a bill on a big
 *   account; those people count as "already following" (we don't know when they followed).
 * - Later checks read a small first page and stop at the first page that holds someone already seen,
 *   so a quiet day costs about 20 user reads.
 * - X doesn't document the order, but returns followers newest first in practice; anyone unknown on a
 *   page counts as new either way, so a different order only means a check may stop a page early.
 */
export const FOLLOWERS = {
  firstRunOptions: [100, 250, 500, 1000],
  firstRunDefault: 100,
  /** A daily check starts with this many, then pages of 100 while every follower is new. */
  firstPage: 20,
  page: 100,
  /** Hard stop per check, whatever happens. */
  maxPerCheck: 1000,
  everyHours: 24,
} as const;

const H = 3_600_000;
const me = async () => (await requireUser()).id;

/** What one follower read costs this user: the owned-read rate for the X app owner, else the follower rate. */
export async function followerUnit() {
  const c = await getConnection();
  const owned = env.appOwner() && Boolean(c?.is_admin);
  return owned ? X_PRICING.ownedRead : X_PRICING.followerRead;
}

export interface FollowerStatus {
  mode: DataMode;
  /** False when the X token predates the follows.read permission (needs one more sign-in). */
  scopeOk: boolean;
  started: boolean;
  startedAt: string | null;
  total: number;
  newThisWeek: number;
  newQualifiedThisWeek: number;
  daily: boolean;
  nextAt: string | null;
  lastAt: string | null;
  lastNew: number | null;
  lastNote: string | null;
  unit: number;
  /** Followers still waiting for a verdict. */
  unscored: number;
  aiOn: boolean;
  /** A check or scoring pass running in the background. */
  run: FollowerRun;
}

export async function followerStatus(businessId: number): Promise<FollowerStatus> {
  const owner = await me();
  const mode = await dataMode();
  const conn = await getConnection();
  const sync = await one<{
    daily: number;
    next_at: string | null;
    last_at: string | null;
    last_new: number | null;
    last_note: string | null;
    started_at: string | null;
  }>("SELECT * FROM follower_sync WHERE owner_id = $1", [owner]);
  const weekAgo = new Date(Date.now() - 7 * 24 * H).toISOString();
  const c = await one<{ total: number; new_week: number; q_week: number }>(
    `SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE f.baseline = 0 AND f.first_seen_at >= $3)::int AS new_week,
       COUNT(*) FILTER (WHERE f.baseline = 0 AND f.first_seen_at >= $3 AND COALESCE(s.user_verdict, s.verdict) = 'qualified')::int AS q_week
     FROM follows f JOIN accounts a ON a.id = f.account_id AND a.source = $2
     LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $4
     WHERE f.owner_id = $1`,
    [owner, mode, weekAgo, businessId],
  );
  const aiOn = scoringAvailable();
  return {
    mode,
    scopeOk: mode === "synthetic" || hasFollowsScope(conn?.scopes),
    started: Boolean(c?.total),
    startedAt: sync?.started_at ?? null,
    total: c?.total ?? 0,
    newThisWeek: c?.new_week ?? 0,
    newQualifiedThisWeek: c?.q_week ?? 0,
    daily: Boolean(sync?.daily),
    nextAt: sync?.next_at ?? null,
    lastAt: sync?.last_at ?? null,
    lastNew: sync?.last_new ?? null,
    lastNote: sync?.last_note ?? null,
    unit: mode === "live" ? await followerUnit() : X_PRICING.ownedRead,
    unscored: aiOn || mode === "synthetic" ? (await followersToScore(owner, businessId, mode)).length : 0,
    aiOn,
    run: await followerRun(owner),
  };
}

/**
 * Cost shown before a check. First check: exactly `limit` follower reads plus scoring them.
 * Later checks: a quiet day reads one small page; `worst` is the hard cap of a check.
 */
export function estimateFollowerCheck(args: { first: boolean; limit: number; unit: number; ai: boolean; brands?: number }) {
  const scoring = (n: number) => (args.ai ? estimateScoringCost(n) * (args.brands ?? 1) : 0);
  if (args.first) {
    const x = args.limit * args.unit;
    const ai = scoring(args.limit);
    return { typical: x + ai, worst: x + ai, reads: args.limit, x, ai };
  }
  const typical = FOLLOWERS.firstPage * args.unit + scoring(5);
  const worst = FOLLOWERS.maxPerCheck * args.unit + scoring(FOLLOWERS.maxPerCheck);
  return {
    typical,
    worst,
    reads: FOLLOWERS.firstPage,
    x: FOLLOWERS.firstPage * args.unit,
    ai: scoring(5),
  };
}

export interface CheckResult {
  read: number;
  newFollowers: number;
  first: boolean;
  scored: number;
  aiCost: number;
}

/** Lists followers, stores anyone new, then scores whoever needs a verdict. */
export async function checkFollowers(opts: { limit?: number; onProgress?: Progress } = {}): Promise<CheckResult> {
  const progress = opts.onProgress ?? (async () => {});
  const owner = await me();
  const mode = await dataMode();
  const src = await source();
  const known = await one<{ n: number }>(
    "SELECT COUNT(*)::int AS n FROM follows f JOIN accounts a ON a.id = f.account_id AND a.source = $2 WHERE f.owner_id = $1",
    [owner, mode],
  );
  const first = !known?.n;
  const cap = first ? Math.min(opts.limit ?? FOLLOWERS.firstRunDefault, FOLLOWERS.maxPerCheck) : FOLLOWERS.maxPerCheck;

  if (mode === "live") await snapshotBalance("before follower check", { force: true });
  let read = 0;
  let added = 0;
  let token: string | undefined;
  let size = first ? Math.min(cap, FOLLOWERS.page) : FOLLOWERS.firstPage;
  await progress("reading", 0, first ? cap : 0);
  try {
    while (read < cap) {
      const page = await src.followers(Math.min(size, cap - read), token);
      read += page.profiles.length;
      const { fresh, sawKnown } = await storeFollowers(owner, page.profiles, mode, first);
      added += fresh;
      await progress("reading", read, first ? cap : 0);
      token = page.nextToken;
      // Later checks stop at the first page that reaches people already seen: everyone after them is older.
      if (!token || (!first && sawKnown) || !page.profiles.length) break;
      size = FOLLOWERS.page;
    }
  } finally {
    if (mode === "live") await snapshotBalance("after follower check", { force: true });
  }

  let scored = 0;
  let aiCost = 0;
  if (scoringAvailable()) {
    const biz = await activeBusiness();
    await progress("scoring", 0, (await followersToScore(owner, biz.id, mode)).length);
    const s = await scoreFollowersAllBrands(owner, mode);
    scored = s.scored;
    aiCost = s.costUsd;
  }
  const note = first ? `started with your newest ${read}` : `${added} new`;
  await q(
    `INSERT INTO follower_sync (owner_id, last_at, last_new, last_note, started_at) VALUES ($1, ${SQL_NOW}, $2, $3, ${SQL_NOW})
     ON CONFLICT (owner_id) DO UPDATE SET last_at = excluded.last_at, last_new = excluded.last_new, last_note = excluded.last_note,
       started_at = COALESCE(follower_sync.started_at, excluded.started_at)`,
    [owner, first ? 0 : added, note],
  );
  return { read, newFollowers: first ? 0 : added, first, scored, aiCost };
}

export type RunPhase = "reading" | "scoring";
type Progress = (phase: RunPhase, done: number, target: number) => Promise<void>;

/**
 * Background runs. A check or a scoring pass runs after the request that started it has answered, so the
 * page stays usable; follower_sync holds its progress for the panel to poll. One run per user at a time.
 */
export interface FollowerRun {
  running: boolean;
  phase: RunPhase | null;
  done: number;
  /** 0 when the size isn't known up front (a later check reads until it reaches known followers). */
  target: number;
  error: string | null;
}

/** A run that hasn't finished after this long died with its server (deploy, timeout); a new one may start. */
const RUN_STALE_MS = 10 * 60_000;

/** Marks a run as started. False when one is already going. */
export async function claimFollowerRun(owner: string, phase: RunPhase = "reading", now = new Date()) {
  const r = await one<{ owner_id: string }>(
    `INSERT INTO follower_sync (owner_id, running_at, run_phase, run_done, run_target, run_error) VALUES ($1, $2, $3, 0, 0, NULL)
     ON CONFLICT (owner_id) DO UPDATE SET running_at = excluded.running_at, run_phase = excluded.run_phase, run_done = 0, run_target = 0, run_error = NULL
     WHERE follower_sync.running_at IS NULL OR follower_sync.running_at < $4
     RETURNING owner_id`,
    [owner, now.toISOString(), phase, new Date(now.getTime() - RUN_STALE_MS).toISOString()],
  );
  return Boolean(r);
}

const runProgress =
  (owner: string): Progress =>
  async (phase, done, target) => {
    await q("UPDATE follower_sync SET run_phase = $2, run_done = $3, run_target = $4 WHERE owner_id = $1", [owner, phase, done, target]);
  };

async function finishFollowerRun(owner: string, error: string | null) {
  await q("UPDATE follower_sync SET running_at = NULL, run_phase = NULL, run_error = $2 WHERE owner_id = $1", [owner, error?.slice(0, 500) ?? null]);
}

export async function followerRun(owner: string, now = new Date()): Promise<FollowerRun> {
  const r = await one<{
    running_at: string | null;
    run_phase: RunPhase | null;
    run_done: number | null;
    run_target: number | null;
    run_error: string | null;
  }>("SELECT running_at, run_phase, run_done, run_target, run_error FROM follower_sync WHERE owner_id = $1", [owner]);
  const running = Boolean(r?.running_at && r.running_at >= new Date(now.getTime() - RUN_STALE_MS).toISOString());
  return {
    running,
    phase: running ? (r?.run_phase ?? "reading") : null,
    done: r?.run_done ?? 0,
    target: r?.run_target ?? 0,
    error: running ? null : (r?.run_error ?? null),
  };
}

/** The body of a background run, once claimed: a follower check, or scoring whoever still needs a verdict. */
export async function runFollowerJob(owner: string, kind: "check" | "score", limit?: number) {
  try {
    if (kind === "check") await checkFollowers({ limit, onProgress: runProgress(owner) });
    else {
      const mode = await dataMode();
      const biz = await activeBusiness();
      await runProgress(owner)("scoring", 0, (await followersToScore(owner, biz.id, mode)).length);
      await scoreFollowersAllBrands(owner, mode);
    }
    await finishFollowerRun(owner, null);
  } catch (err) {
    await finishFollowerRun(owner, err instanceof Error ? err.message : String(err));
  }
}

/** Stores one page. Returns how many were new and whether the page reached someone already seen. */
async function storeFollowers(owner: string, profiles: PlatformProfile[], mode: DataMode, baseline: boolean) {
  if (!profiles.length) return { fresh: 0, sawKnown: false };
  const ids = profiles.map((p) => `x:${p.platformUserId}`);
  const seen = new Set(
    (await q<{ account_id: string }>("SELECT account_id FROM follows WHERE owner_id = $1 AND account_id = ANY($2::text[])", [owner, ids])).map(
      (r) => r.account_id,
    ),
  );
  let fresh = 0;
  await tx(async (t) => {
    for (const p of profiles) {
      await upsertAccount(t, p, mode);
      if (seen.has(`x:${p.platformUserId}`)) continue;
      await t.query(`INSERT INTO follows (owner_id, account_id, first_seen_at, baseline) VALUES ($1, $2, ${SQL_NOW}, $3) ON CONFLICT DO NOTHING`, [
        owner,
        `x:${p.platformUserId}`,
        baseline ? 1 : 0,
      ]);
      fresh++;
    }
  });
  return { fresh, sawKnown: seen.size > 0 };
}

/** Turns the daily check on or off. Turning it on schedules the next check a day after the last one. */
export async function setFollowerDaily(on: boolean) {
  const owner = await me();
  const last = await one<{ last_at: string | null }>("SELECT last_at FROM follower_sync WHERE owner_id = $1", [owner]);
  const next = on ? nextCheck(last?.last_at ?? null) : null;
  await q(
    `INSERT INTO follower_sync (owner_id, daily, next_at) VALUES ($1, $2, $3)
     ON CONFLICT (owner_id) DO UPDATE SET daily = excluded.daily, next_at = excluded.next_at`,
    [owner, on ? 1 : 0, next],
  );
  return next;
}

/** A day after the last check, or right away (next cron tick) if that's already passed. */
export function nextCheck(lastAt: string | null, now = new Date()) {
  const due = lastAt ? new Date(new Date(lastAt).getTime() + FOLLOWERS.everyHours * H) : now;
  return (due < now ? now : due).toISOString();
}

/** Runs every user's daily follower check that is due. Called by the hourly cron. */
export async function runDueFollowerChecks(now = new Date(), limit = 20) {
  const due = await q<{ owner_id: string }>("SELECT owner_id FROM follower_sync WHERE daily = 1 AND next_at <= $1 ORDER BY next_at LIMIT $2", [
    now.toISOString(),
    limit,
  ]);
  const results: { owner: string; ok: boolean; note: string }[] = [];
  for (const { owner_id } of due) {
    let ok = true;
    let keepOn = true;
    let note: string;
    // Someone's own check is already running: try again next hour.
    if (!(await claimFollowerRun(owner_id, "reading", now))) continue;
    try {
      const r = await runAsUser(owner_id, () => checkFollowers({ onProgress: runProgress(owner_id) }));
      note = `${r.newFollowers} new, scored ${r.scored}.`;
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
      // Out of budget or missing permission: stop rather than fail every day.
      if (/budget|spending limit|follows\.read|not connected|disabled/i.test(note)) keepOn = false;
      await q("UPDATE follower_sync SET last_note = $2 WHERE owner_id = $1", [owner_id, note.slice(0, 500)]);
    }
    // The cron's own failures show as the last check's note, not as an error under the panel.
    await finishFollowerRun(owner_id, null);
    await q("UPDATE follower_sync SET daily = $2, next_at = $3 WHERE owner_id = $1", [
      owner_id,
      keepOn ? 1 : 0,
      keepOn ? new Date(now.getTime() + FOLLOWERS.everyHours * H).toISOString() : null,
    ]);
    results.push({ owner: owner_id, ok, note });
  }
  return results;
}
