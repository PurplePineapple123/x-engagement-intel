import "server-only";
import { one, q } from "./db";
import { gates } from "./config";
import { dataMode, importEngagement, previewEngagementImport, syncRecentPosts, type PostRow } from "./data";
import { estimateScoringCost } from "./scoring";
import { scorePostAllBrands } from "./brands";
import { runAsUser } from "./session";

/**
 * Auto-monitor: re-scans a post on a schedule and scores anyone new.
 * Hourly while the post is under 48 hours old, then daily, and it stops at 7 days because
 * replies are only reachable through X's 7-day recent search. Every run goes through the
 * normal budget checks, so it can't spend past the user's cap.
 */
export const MONITOR = { hourlyForHours: 48, stopAfterDays: 7 } as const;

const H = 3_600_000;

/** When the next run is due, or null once the post is too old to monitor. */
export function nextRun(createdAt: string, now = new Date()): Date | null {
  const age = now.getTime() - new Date(createdAt).getTime();
  if (age >= MONITOR.stopAfterDays * 24 * H) return null;
  const next = new Date(now.getTime() + (age < MONITOR.hourlyForHours * H ? H : 24 * H));
  const stop = new Date(new Date(createdAt).getTime() + MONITOR.stopAfterDays * 24 * H);
  return next > stop ? null : next;
}

export function monitorStopsAt(createdAt: string) {
  return new Date(new Date(createdAt).getTime() + MONITOR.stopAfterDays * 24 * H);
}

/**
 * Rough worst case per day. X bills each person once per UTC day, so repeat scans the same day only
 * pay for new people; a day costs about one full scan plus scoring whoever is new.
 */
export function monitorDailyEstimate(post: PostRow) {
  const scan = previewEngagementImport(post);
  const people = scan.lines.reduce((n, l) => n + l.userReads, 0);
  const ai = gates.autoQualification() ? estimateScoringCost(Math.ceil(people * 0.2) + 5) : 0;
  return scan.total + ai;
}

export async function setMonitor(postId: string, ownerId: string, on: boolean) {
  const post = await one<{ created_at: string }>("SELECT created_at FROM posts WHERE id = $1 AND owner_id = $2", [postId, ownerId]);
  if (!post) throw new Error("Unknown post.");
  if (!on) {
    await q("UPDATE posts SET monitor = 0, monitor_next_at = NULL, monitor_note = NULL WHERE id = $1", [postId]);
    return null;
  }
  const next = nextRun(post.created_at);
  if (!next) throw new Error(`This post is over ${MONITOR.stopAfterDays} days old. X no longer returns its replies, so there's nothing new to watch.`);
  // First run straight away on the next cron tick.
  await q("UPDATE posts SET monitor = 1, monitor_next_at = $2, monitor_note = NULL WHERE id = $1", [postId, new Date().toISOString()]);
  return next;
}

/** Runs every monitored post that is due. Called by the cron route. */
export async function runDueMonitors(now = new Date(), limit = 20) {
  const due = await q<{ id: string; owner_id: string; created_at: string }>(
    "SELECT id, owner_id, created_at FROM posts WHERE monitor = 1 AND monitor_next_at <= $1 AND source = 'live' ORDER BY monitor_next_at LIMIT $2",
    [now.toISOString(), limit],
  );
  const results: { id: string; ok: boolean; note: string }[] = [];
  for (const p of due) {
    const next = nextRun(p.created_at, now);
    let note: string;
    let ok = true;
    let keepOn = Boolean(next);
    try {
      note = await runAsUser(p.owner_id, async () => {
        const n = await importEngagement(p.id);
        if (!gates.autoQualification()) return `Scanned: ${n} engagement records.`;
        const s = await scorePostAllBrands(p.id);
        return `Scanned: ${n} engagement records, scored ${s.scored} new.`;
      });
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
      // Out of budget: stop rather than fail every hour.
      if (/budget|spending limit/i.test(note)) keepOn = false;
    }
    if (!next) note += ` Stopped: the post is ${MONITOR.stopAfterDays} days old.`;
    await q("UPDATE posts SET monitor = $2, monitor_next_at = $3, monitor_last_at = $4, monitor_note = $5 WHERE id = $1", [
      p.id,
      keepOn ? 1 : 0,
      keepOn && next ? next.toISOString() : null,
      now.toISOString(),
      note.slice(0, 500),
    ]);
    results.push({ id: p.id, ok, note });
  }
  return results;
}

// ---------- Auto-check new posts ----------

/** How many of your newest posts an hourly check asks X for (only ones newer than your latest synced post). */
export const AUTO_CHECK_SYNC = 10;

/**
 * Hourly, for users who turned on "Auto-check new posts": syncs posts newer than the latest one already synced,
 * then hands every new post (created since the switch went on) to auto-monitor, which scans it for leads on this
 * same cron tick and keeps watching it like any monitored post. All reads go through the normal budget checks;
 * running out of budget, losing the X connection or leaving live mode turns the switch off.
 */
export async function runDueOwnPostChecks(now = new Date(), limit = 20) {
  const due = await q<{ id: string; since: string | null }>(
    "SELECT id, own_auto_since AS since FROM users WHERE own_auto = 1 AND (own_auto_next_at IS NULL OR own_auto_next_at <= $1) ORDER BY own_auto_next_at NULLS FIRST LIMIT $2",
    [now.toISOString(), limit],
  );
  const results: { user: string; ok: boolean; note: string }[] = [];
  for (const u of due) {
    // Claim it first (a little under an hour, so the next hourly tick still finds it due).
    await q("UPDATE users SET own_auto_next_at = $2 WHERE id = $1", [u.id, new Date(now.getTime() + 55 * 60_000).toISOString()]);
    let ok = true;
    let keepOn = true;
    let note: string;
    try {
      note = await runAsUser(u.id, async () => {
        if ((await dataMode()) !== "live") throw new Error("Auto-check only runs in live data mode.");
        const latest = await one<{ t: string | null }>(
          "SELECT MAX(created_at) AS t FROM posts WHERE owner_id = $1 AND source = 'live' AND competitor_id IS NULL",
          [u.id],
        );
        const synced = await syncRecentPosts(AUTO_CHECK_SYNC, latest?.t ? new Date(Date.parse(latest.t) + 1000) : undefined);
        const since = u.since ?? now.toISOString();
        const fresh = await q<{ id: string; monitor: number }>(
          "SELECT id, monitor FROM posts WHERE owner_id = $1 AND source = 'live' AND competitor_id IS NULL AND auto_checked = 0 AND created_at >= $2",
          [u.id, since],
        );
        let watching = 0;
        for (const p of fresh) {
          await q("UPDATE posts SET auto_checked = 1 WHERE id = $1", [p.id]);
          if (p.monitor) continue;
          try {
            await setMonitor(p.id, u.id, true);
            watching++;
          } catch {
            // Too old to monitor (X no longer returns its replies): nothing to watch.
          }
        }
        return synced || watching ? `${synced} new post${synced === 1 ? "" : "s"}, ${watching} now auto-monitored.` : "No new posts.";
      });
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
      if (/budget|spending limit|usage limit|credit|not connected|sign-in|disabled|data mode|X_LIVE/i.test(note)) keepOn = false;
    }
    await q("UPDATE users SET own_auto = $2, own_auto_next_at = $3, own_auto_last_at = $4, own_auto_note = $5 WHERE id = $1", [
      u.id,
      keepOn ? 1 : 0,
      keepOn ? new Date(now.getTime() + 55 * 60_000).toISOString() : null,
      now.toISOString(),
      (keepOn ? note : `Turned off: ${note}`).slice(0, 300),
    ]);
    results.push({ user: u.id, ok, note });
  }
  return results;
}

export async function ownAutoSchedule(userId: string) {
  const r = await one<{ is_on: number; last_at: string | null; note: string | null }>(
    "SELECT own_auto AS is_on, own_auto_last_at AS last_at, own_auto_note AS note FROM users WHERE id = $1",
    [userId],
  );
  return { on: Boolean(r?.is_on), lastAt: r?.last_at ?? null, note: r?.note ?? null };
}

/** Turning it on picks up posts from now on; the first check runs on the next hourly tick. */
export async function setOwnAuto(userId: string, on: boolean, now = new Date()) {
  if (on)
    await q(
      "UPDATE users SET own_auto = 1, own_auto_since = CASE WHEN own_auto = 1 THEN own_auto_since ELSE $2 END, own_auto_next_at = NULL, own_auto_note = NULL WHERE id = $1",
      [userId, now.toISOString()],
    );
  else await q("UPDATE users SET own_auto = 0, own_auto_next_at = NULL WHERE id = $1", [userId]);
}
