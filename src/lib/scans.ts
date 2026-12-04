import "server-only";
import { one, q } from "./db";
import { activeBusiness, importEngagement } from "./data";
import { scorePost } from "./scoring";
import { gates } from "./config";
import { demoAiOn } from "./demo-ai";
import type { EngagementType } from "./platforms/types";

/**
 * A post's lead scan, run in the background. POST /api/scan/run claims it and answers at once; the scan then
 * reads each signal (storing people as it goes, so the lead list fills in), scores them, and records its
 * progress in post_scans for the post page to poll. One scan per post at a time.
 */
export type ScanStep = EngagementType | "scoring";

export interface ScanState {
  postId: string;
  running: boolean;
  step: ScanStep | null;
  /** People found per signal so far. */
  counts: Partial<Record<EngagementType, number>>;
  /** Distinct people found so far. */
  found: number;
  scored: number;
  toScore: number;
  error: string | null;
  /** When the last scan ended (ISO), so a page can tell a scan it hasn't shown yet. */
  finishedAt: string | null;
}

/** A scan that hasn't finished after this long died with its server (deploy, timeout); a new one may start. */
const STALE_MS = 10 * 60_000;

interface Row {
  post_id: string;
  running_at: string | null;
  step: ScanStep | null;
  counts: string | null;
  found: number;
  scored: number;
  to_score: number;
  error: string | null;
  finished_at: string | null;
}

function toState(postId: string, r: Row | null, now = new Date()): ScanState {
  const running = Boolean(r?.running_at && r.running_at >= new Date(now.getTime() - STALE_MS).toISOString());
  const stale = Boolean(r?.running_at) && !running;
  return {
    postId,
    running,
    step: running ? (r?.step ?? "like") : null,
    counts: r?.counts ? (JSON.parse(r.counts) as ScanState["counts"]) : {},
    found: r?.found ?? 0,
    scored: r?.scored ?? 0,
    toScore: r?.to_score ?? 0,
    error: stale ? "The scan stopped before it finished. Leads found so far are kept; try again." : running ? null : (r?.error ?? null),
    finishedAt: r?.finished_at ?? null,
  };
}

/** Marks a scan as started. False when the post isn't the owner's or a scan of it is already going. */
export async function claimScan(postId: string, owner: string, now = new Date()) {
  const post = await one<{ id: string }>("SELECT id FROM posts WHERE id = $1 AND owner_id = $2", [postId, owner]);
  if (!post) return { ok: false as const, error: "Unknown post." };
  const r = await one<{ post_id: string }>(
    `INSERT INTO post_scans (post_id, owner_id, running_at, step, counts, found, scored, to_score, error) VALUES ($1, $2, $3, 'like', '{}', 0, 0, 0, NULL)
     ON CONFLICT (post_id) DO UPDATE SET owner_id = excluded.owner_id, running_at = excluded.running_at, step = 'like', counts = '{}', found = 0, scored = 0, to_score = 0, error = NULL
     WHERE post_scans.running_at IS NULL OR post_scans.running_at < $4
     RETURNING post_id`,
    [postId, owner, now.toISOString(), new Date(now.getTime() - STALE_MS).toISOString()],
  );
  return r ? { ok: true as const } : { ok: false as const, error: "This post is already being scanned." };
}

/** Scan progress for some of the owner's posts. Posts never scanned in the background come back idle. */
export async function scanStates(owner: string, postIds: string[], now = new Date()): Promise<ScanState[]> {
  if (!postIds.length) return [];
  const rows = await q<Row>(
    "SELECT post_id, running_at, step, counts, found, scored, to_score, error, finished_at FROM post_scans WHERE owner_id = $1 AND post_id = ANY($2::text[])",
    [owner, postIds],
  );
  const byId = new Map(rows.map((r) => [r.post_id, r]));
  return postIds.map((id) => toState(id, byId.get(id) ?? null, now));
}

export async function scanState(owner: string, postId: string) {
  return (await scanStates(owner, [postId]))[0];
}

/** The body of a claimed scan: read every signal, then score whoever needs it. Never throws. */
export async function runScan(postId: string) {
  try {
    await importEngagement(postId, async ({ step, counts, found }) => {
      await q("UPDATE post_scans SET step = $2, counts = $3, found = $4 WHERE post_id = $1", [postId, step, JSON.stringify(counts), found]);
    });
    if (gates.autoQualification() || demoAiOn()) {
      await q("UPDATE post_scans SET step = 'scoring' WHERE post_id = $1", [postId]);
      await scorePost(postId, await activeBusiness(), {
        onProgress: (done, total) => q("UPDATE post_scans SET scored = $2, to_score = $3 WHERE post_id = $1", [postId, done, total]).then(() => undefined),
      });
    }
    await finish(postId, null);
  } catch (err) {
    await finish(postId, err instanceof Error ? err.message : String(err));
  }
}

async function finish(postId: string, error: string | null) {
  await q("UPDATE post_scans SET running_at = NULL, step = NULL, error = $2, finished_at = $3 WHERE post_id = $1", [
    postId,
    error?.slice(0, 500) ?? null,
    new Date().toISOString(),
  ]);
}
