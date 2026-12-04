import "server-only";
import { one, q } from "./db";
import { env } from "./config";
import { currentUser } from "./session";
import { X_PRICING } from "./platforms/x/pricing";
import type { Usage } from "./platforms/types";

export function costOf(u: Partial<Usage>, eventType?: string): number {
  const ev = eventType ? (X_PRICING.events[eventType] ?? 0.005) * (u.events ?? 0) : 0;
  return (
    (u.postReads ?? 0) * X_PRICING.postRead +
    (u.userReads ?? 0) * X_PRICING.userRead +
    (u.ownedReads ?? 0) * X_PRICING.ownedRead +
    (u.mediaReads ?? 0) * X_PRICING.mediaRead +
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
  /** Who pays. Defaults to the signed-in user; null for calls that belong to nobody. */
  ownerId?: string | null;
  /** Resources in the response X had already billed earlier the same UTC day. */
  dupResources?: number;
}) {
  const owner = args.ownerId !== undefined ? args.ownerId : ((await currentUser())?.id ?? null);
  const cost = args.costUsd ?? costOf(args.usage, args.eventType);
  await q(
    `INSERT INTO api_calls (platform, mode, endpoint, status, post_reads, user_reads, owned_reads, events, est_cost_usd, post_id, note, owner_id, media_reads, dup_resources)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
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
      owner,
      args.usage.mediaReads ?? 0,
      args.dupResources ?? 0,
    ],
  );
  return cost;
}

/** Spend for the signed-in user (or the given user). */
export async function spend(mode: "live" | "synthetic", userId?: string) {
  const owner = userId ?? (await currentUser())?.id ?? "";
  return (await one<{ total: number; calls: number; post_reads: number; user_reads: number; owned_reads: number; events: number }>(
    `SELECT COALESCE(SUM(est_cost_usd),0)::float8 AS total, COUNT(*)::int AS calls,
            COALESCE(SUM(post_reads),0)::int AS post_reads, COALESCE(SUM(user_reads),0)::int AS user_reads,
            COALESCE(SUM(owned_reads),0)::int AS owned_reads, COALESCE(SUM(events),0)::int AS events
     FROM api_calls WHERE mode = $1 AND owner_id = $2`,
    [mode, owner],
  ))!;
}

/** The same spend split by provider (x, anthropic, firecrawl, hunter), plus X resources not charged thanks to same-day dedup. */
export async function spendByPlatform(mode: "live" | "synthetic", userId?: string) {
  const owner = userId ?? (await currentUser())?.id ?? "";
  const rows = await q<{ platform: string; total: number; calls: number; media_reads: number; dup: number }>(
    `SELECT platform, COALESCE(SUM(est_cost_usd),0)::float8 AS total, COUNT(*)::int AS calls,
            COALESCE(SUM(media_reads),0)::int AS media_reads, COALESCE(SUM(dup_resources),0)::int AS dup
     FROM api_calls WHERE mode = $1 AND owner_id = $2 GROUP BY platform ORDER BY total DESC`,
    [mode, owner],
  );
  return rows;
}

/** Live spend across every user (what the shared X, Claude, Firecrawl and Hunter accounts are billed). */
export async function globalSpend() {
  return (await one<{ total: number }>("SELECT COALESCE(SUM(est_cost_usd),0)::float8 AS total FROM api_calls WHERE mode = 'live'"))!.total;
}

/**
 * Each user has their own live spend cap (APP_BUDGET_USD, or a per-user override set by an admin).
 * All users together also share GLOBAL_BUDGET_USD; `remaining` is whichever is smaller.
 */
export async function budget() {
  const u = await currentUser();
  const limit = u?.budget_usd ?? env.budgetUsd();
  const live = (await spend("live")).total;
  const globalLimit = env.globalBudgetUsd();
  const globalRemaining = Math.max(0, globalLimit - (await globalSpend()));
  const own = Math.max(0, limit - live);
  return { limit, spent: live, remaining: Math.min(own, globalRemaining), globalLimit, globalRemaining, globalBound: globalRemaining < own };
}

export class BudgetExceededError extends Error {}

/** Throws unless the worst-case estimate fits in the remaining live budget. */
export async function assertWithinBudget(estimateUsd: number) {
  const b = await budget();
  if (estimateUsd <= b.remaining + 1e-9) return;
  const admin = Boolean((await currentUser())?.is_admin);
  if (b.globalBound) {
    throw new BudgetExceededError(
      admin
        ? `The app has reached its overall spending limit ($${b.globalLimit.toFixed(2)} across all users). Raise GLOBAL_BUDGET_USD to continue.`
        : `Engagement Intel has reached its usage limit for now, so live reads are paused for everyone. Try again later, or contact ${env.support().label}.`,
    );
  }
  throw new BudgetExceededError(
    `This needs up to $${estimateUsd.toFixed(3)}, but you have $${b.remaining.toFixed(3)} left of your $${b.limit.toFixed(2)} credit.` +
      (admin ? " Raise your cap on the Users page." : ` For more, contact ${env.support().label}.`),
  );
}

/** Worst-case estimate for importing engagement on one post. */
export function estimateEngagementImport(p: {
  likes: number;
  reposts: number;
  quotes: number;
  replies: number;
  createdAt: string;
  /** Someone else's post. likesReadable: what earlier competitor scans showed (null = not known yet). */
  competitor?: { likesReadable: boolean | null };
}) {
  const noLikes = p.competitor?.likesReadable === false;
  const likers = noLikes ? 0 : Math.min(p.likes, X_PRICING.likingUsersCap);
  const reposters = p.reposts;
  const ageDays = (Date.now() - new Date(p.createdAt).getTime()) / 86_400_000;
  const repliesSearchable = ageDays <= X_PRICING.recentSearchDays ? p.replies : 0;
  const lines = [
    {
      label: noLikes
        ? "Likers: X hasn't shared likers on others' posts so far (free if empty)"
        : p.competitor && p.competitor.likesReadable == null
          ? `Likers (max ${X_PRICING.likingUsersCap}; X may not share them on others' posts, and empty costs nothing)`
          : `Likers (GET liking_users, max ${X_PRICING.likingUsersCap})`,
      userReads: likers,
      postReads: 0,
    },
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
