import "server-only";
import { one, q } from "./db";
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

export async function recordCall(args: {
  platform: string;
  mode: "live" | "synthetic";
  endpoint: string;
  status?: number;
  usage: Partial<Usage>;
  eventType?: string;
  postId?: string;
  note?: string;
  /** Pre-computed cost for non-X calls (e.g. Claude scoring). */
  costUsd?: number;
}) {
  const cost = args.costUsd ?? costOf(args.usage, args.eventType);
  await q(
    `INSERT INTO api_calls (platform, mode, endpoint, status, post_reads, user_reads, owned_reads, events, est_cost_usd, post_id, note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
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
    ],
  );
  return cost;
}

export async function spend(mode: "live" | "synthetic") {
  return (await one<{ total: number; calls: number; post_reads: number; user_reads: number; owned_reads: number; events: number }>(
    `SELECT COALESCE(SUM(est_cost_usd),0)::float8 AS total, COUNT(*)::int AS calls,
            COALESCE(SUM(post_reads),0)::int AS post_reads, COALESCE(SUM(user_reads),0)::int AS user_reads,
            COALESCE(SUM(owned_reads),0)::int AS owned_reads, COALESCE(SUM(events),0)::int AS events
     FROM api_calls WHERE mode = $1`,
    [mode],
  ))!;
}

export async function budget() {
  const limit = env.budgetUsd();
  const live = (await spend("live")).total;
  return { limit, spent: live, remaining: Math.max(0, limit - live) };
}

export class BudgetExceededError extends Error {}

/** Throws unless the worst-case estimate fits in the remaining live budget. */
export async function assertWithinBudget(estimateUsd: number) {
  const b = await budget();
  if (estimateUsd > b.remaining + 1e-9) {
    throw new BudgetExceededError(
      `Estimated cost $${estimateUsd.toFixed(3)} exceeds remaining budget $${b.remaining.toFixed(3)} of $${b.limit.toFixed(2)}.`,
    );
  }
}

/** Worst-case estimate for importing engagement on one post. */
export function estimateEngagementImport(p: { likes: number; reposts: number; quotes: number; replies: number; createdAt: string }) {
  const likers = Math.min(p.likes, X_PRICING.likingUsersCap);
  const reposters = p.reposts;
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
