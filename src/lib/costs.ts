import "server-only";
import { db } from "./db";
import { env } from "./config";
import { X_PRICING } from "./platforms/x/pricing";
import type { Usage } from "./platforms/types";

export function costOf(u: Partial<Usage>, eventType?: string): number {
  const ev = eventType ? (X_PRICING.events[eventType] ?? 0.005) * (u.events ?? 0) : 0;
  return (
    (u.postReads ?? 0) * X_PRICING.postRead +
    (u.userReads ?? 0) * X_PRICING.userRead +
    (u.ownedReads ?? 0) * X_PRICING.ownedRead +
    ev
  );
}

export function recordCall(args: {
  platform: string;
  mode: "live" | "synthetic";
  endpoint: string;
  status?: number;
  usage: Partial<Usage>;
  eventType?: string;
  postId?: string;
  note?: string;
}) {
  const cost = costOf(args.usage, args.eventType);
  db()
    .prepare(
      `INSERT INTO api_calls (platform, mode, endpoint, status, post_reads, user_reads, owned_reads, events, est_cost_usd, post_id, note)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      args.platform,
      args.mode,
      args.endpoint,
      args.status ?? null,
      args.usage.postReads ?? 0,
      args.usage.userReads ?? 0,
      args.usage.ownedReads ?? 0,
      args.usage.events ?? 0,
      cost,
      args.postId ?? null,
      args.note ?? null,
    );
  return cost;
}

export function spend(mode: "live" | "synthetic") {
  const r = db()
    .prepare(
      `SELECT COALESCE(SUM(est_cost_usd),0) AS total, COUNT(*) AS calls,
              COALESCE(SUM(post_reads),0) AS post_reads, COALESCE(SUM(user_reads),0) AS user_reads,
              COALESCE(SUM(owned_reads),0) AS owned_reads, COALESCE(SUM(events),0) AS events
       FROM api_calls WHERE mode = ?`,
    )
    .get(mode) as { total: number; calls: number; post_reads: number; user_reads: number; owned_reads: number; events: number };
  return r;
}

export function budget() {
  const limit = env.budgetUsd();
  const live = spend("live").total;
  return { limit, spent: live, remaining: Math.max(0, limit - live) };
}

export class BudgetExceededError extends Error {}

/** Throws unless the worst-case estimate fits in the remaining live budget. */
export function assertWithinBudget(estimateUsd: number) {
  const b = budget();
  if (estimateUsd > b.remaining + 1e-9) {
    throw new BudgetExceededError(
      `Estimated cost $${estimateUsd.toFixed(3)} exceeds remaining budget $${b.remaining.toFixed(3)} of $${b.limit.toFixed(2)}.`,
    );
  }
}

/** Worst-case estimate for importing engagement on one post. */
export function estimateEngagementImport(p: { likes: number; reposts: number; quotes: number; replies: number; createdAt: string }) {
  const likers = Math.min(p.likes, X_PRICING.likingUsersCap);
  const reposters = p.reposts; // no documented cap; paginated 100 per page
  const ageDays = (Date.now() - new Date(p.createdAt).getTime()) / 86_400_000;
  const repliesSearchable = ageDays <= X_PRICING.recentSearchDays ? p.replies : 0;
  const lines = [
    { label: `Likers (GET liking_users, max ${X_PRICING.likingUsersCap})`, userReads: likers, postReads: 0 },
    { label: "Reposters (GET retweeted_by)", userReads: reposters, postReads: 0 },
    { label: "Quote posts + authors (GET quote_tweets)", userReads: p.quotes, postReads: p.quotes },
    {
      label: repliesSearchable
        ? "Replies + authors (recent search, conversation_id)"
        : "Replies (post older than 7 days: not reachable via recent search)",
      userReads: repliesSearchable,
      postReads: repliesSearchable,
    },
  ].map((l) => ({ ...l, cost: costOf({ userReads: l.userReads, postReads: l.postReads }) }));
  return { lines, total: lines.reduce((s, l) => s + l.cost, 0) };
}
