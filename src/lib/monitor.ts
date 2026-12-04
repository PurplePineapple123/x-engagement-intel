import "server-only";
import { one, q } from "./db";
import { gates } from "./config";
import { activeBusiness, importEngagement, previewEngagementImport, type PostRow } from "./data";
import { estimateScoringCost, scorePost } from "./scoring";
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
        const s = await scorePost(p.id, await activeBusiness());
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
