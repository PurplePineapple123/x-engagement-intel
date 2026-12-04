import "server-only";
import { env, gates } from "@/lib/config";
import { ENGAGER_USER_UNIT, X_PRICING } from "./pricing";
import { MEDIA_PARAMS, POST_FIELDS, USER_FIELDS } from "./fields";
import { len, xGet, XApiError, type XResponse } from "./client";
import { mapPost, mapUser, type XMedia, type XPost, type XUser } from "./map";
import { getConnection } from "./oauth";
import type { EngagedProfile, EngagementFetchResult, EngagementProgress, EngagementSource, EngagementType, FollowerPage, PlatformPost, PlatformProfile, PostCounts } from "../types";

export class GateError extends Error {}

function requireGate(ok: boolean, name: string) {
  if (!ok) throw new GateError(`${name} is disabled. See docs/FEASIBILITY.md before enabling it.`);
}

export const FOLLOWS_SCOPE_MESSAGE = "Sign in with X again to let the app read your followers (it needs X's follows.read permission).";
/** Tokens granted before follows.read was requested can't list followers until the person signs in again. */
export const hasFollowsScope = (scopes: string | null | undefined) => (scopes ?? "").split(/\s+/).includes("follows.read");

const PAGE_LIMIT = 10; // hard stop on pagination per endpoint per import (1,000 accounts)

export class LiveXSource implements EngagementSource {
  readonly platform = "x" as const;
  readonly mode = "live" as const;

  private async conn() {
    const c = await getConnection();
    if (!c) throw new GateError("Connect your X account first.");
    return c;
  }

  async me(): Promise<PlatformProfile> {
    requireGate(gates.liveOwnReads(), "X_LIVE_OWN_READS");
    const r = await xGet<XUser>("/users/me", { "user.fields": USER_FIELDS }, {
      maxCostUsd: X_PRICING.userRead,
      bill: "user",
    });
    return mapUser(r.data!);
  }

  async recentPosts(limit: number, since?: Date, until?: Date): Promise<PlatformPost[]> {
    requireGate(gates.liveOwnReads(), "X_LIVE_OWN_READS");
    const c = await this.conn();
    // Owned-read pricing applies only to the X app owner (the admin), not to invited users.
    const owned = env.appOwner() && Boolean(c.is_admin);
    const unit = owned ? X_PRICING.ownedRead : X_PRICING.postRead;
    const out: PlatformPost[] = [];
    let token: string | undefined;
    // Pages of up to 100 until `limit` posts (or the date range) is covered.
    do {
      const max = Math.min(Math.max(limit - out.length, 5), 100);
      const r = await xGet<XPost[]>(
        `/users/${c.platform_user_id}/tweets`,
        {
          max_results: String(max),
          exclude: "retweets,replies",
          "post.fields": POST_FIELDS,
          ...MEDIA_PARAMS,
          start_time: since?.toISOString(),
          end_time: until?.toISOString(),
          pagination_token: token,
        },
        {
          maxCostUsd: max * (unit + X_PRICING.mediaRead),
          bill: owned ? "owned" : "post",
          note: owned ? "owned read" : "post read (not app owner)",
        },
      );
      const media = (r.includes?.media ?? []) as XMedia[];
      out.push(...(r.data ?? []).map((p) => mapPost(p, c.username, media)));
      token = r.meta?.next_token;
    } while (token && out.length < limit);
    return out.slice(0, limit);
  }

  async post(id: string): Promise<PlatformPost | null> {
    requireGate(gates.liveOwnReads(), "X_LIVE_OWN_READS");
    const c = await this.conn();
    const r = await xGet<XPost>(`/tweets/${id}`, { "post.fields": POST_FIELDS, ...MEDIA_PARAMS }, {
      maxCostUsd: X_PRICING.postRead,
      bill: "post",
    });
    if (!r.data) return null;
    // Scope guard: this tool only analyses the connected account's own posts.
    if (r.data.author_id !== c.platform_user_id) {
      throw new GateError("That post belongs to another account. This tool only analyses your own posts.");
    }
    return mapPost(r.data, c.username, (r.includes?.media ?? []) as XMedia[]);
  }

  async userByUsername(username: string): Promise<PlatformProfile | null> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    await this.conn();
    try {
      const r = await xGet<XUser>(`/users/by/username/${encodeURIComponent(username)}`, { "user.fields": USER_FIELDS }, {
        maxCostUsd: X_PRICING.userRead,
        bill: "user",
        note: "competitor lookup",
      });
      return r.data ? mapUser(r.data) : null;
    } catch (e) {
      if (e instanceof XApiError && (e.status === 404 || e.status === 400)) return null;
      throw e;
    }
  }

  async searchUsers(query: string, maxResults: number): Promise<PlatformProfile[]> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    await this.conn();
    const r = await xGet<XUser[]>(
      "/users/search",
      { query, max_results: String(maxResults), "user.fields": USER_FIELDS },
      { maxCostUsd: maxResults * X_PRICING.userRead, bill: "user", note: "account search" },
    );
    return (r.data ?? []).map(mapUser);
  }

  async userPosts(user: { platformUserId: string; username: string }, limit: number, until?: Date): Promise<PlatformPost[]> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    await this.conn();
    const out: PlatformPost[] = [];
    let token: string | undefined;
    do {
      const max = Math.min(Math.max(limit - out.length, 5), 100);
      const r = await xGet<XPost[]>(
        `/users/${user.platformUserId}/tweets`,
        {
          max_results: String(max),
          exclude: "retweets,replies",
          "post.fields": POST_FIELDS,
          ...MEDIA_PARAMS,
          end_time: until?.toISOString(),
          pagination_token: token,
        },
        { maxCostUsd: max * (X_PRICING.postRead + X_PRICING.mediaRead), bill: "post", note: `competitor posts @${user.username}` },
      );
      const media = (r.includes?.media ?? []) as XMedia[];
      out.push(...(r.data ?? []).map((p) => mapPost(p, user.username, media)));
      token = r.meta?.next_token;
    } while (token && out.length < limit);
    return out.slice(0, limit);
  }


  /**
   * One page of your followers. Uses /users/{id}/followers (not /users/me/followers): with your own id it
   * qualifies for the owned-read rate when you own the X app. Needs the follows.read scope.
   */
  async followers(maxResults: number, paginationToken?: string): Promise<FollowerPage> {
    requireGate(gates.liveOwnReads(), "X_LIVE_OWN_READS");
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    const c = await this.conn();
    if (!hasFollowsScope(c.scopes)) throw new GateError(FOLLOWS_SCOPE_MESSAGE);
    const owned = env.appOwner() && Boolean(c.is_admin);
    const max = Math.max(1, Math.min(1000, Math.round(maxResults)));
    const r = await xGet<XUser[]>(
      `/users/${c.platform_user_id}/followers`,
      { max_results: String(max), pagination_token: paginationToken, "user.fields": USER_FIELDS },
      {
        maxCostUsd: max * (owned ? X_PRICING.ownedRead : X_PRICING.followerRead),
        bill: owned ? "owned" : "user",
        note: owned ? "followers (owned read)" : "followers",
      },
    );
    return { profiles: (r.data ?? []).map(mapUser), nextToken: r.meta?.next_token };
  }

  /**
   * One page of another account's followers (a tracked competitor). Same endpoint as your own, billed at the
   * follower rate ($0.010 per user returned). X lists followers newest first.
   */
  async followersOf(user: { platformUserId: string; username: string }, maxResults: number, paginationToken?: string): Promise<FollowerPage> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    const c = await this.conn();
    if (!hasFollowsScope(c.scopes)) throw new GateError(FOLLOWS_SCOPE_MESSAGE);
    const max = Math.max(1, Math.min(1000, Math.round(maxResults)));
    const r = await xGet<XUser[]>(
      `/users/${user.platformUserId}/followers`,
      { max_results: String(max), pagination_token: paginationToken, "user.fields": USER_FIELDS },
      { maxCostUsd: max * X_PRICING.followerRead, bill: "user", note: `followers of @${user.username}` },
    );
    return { profiles: (r.data ?? []).map(mapUser), nextToken: r.meta?.next_token };
  }

  async metrics(id: string, dbPostId?: string): Promise<PostCounts | null> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    await this.conn();
    const r = await xGet<XPost>(`/tweets/${id}`, { "post.fields": "public_metrics" }, {
      maxCostUsd: X_PRICING.postRead,
      bill: "post",
      postId: dbPostId,
      note: "counts check before rescan",
    });
    const m = r.data?.public_metrics;
    if (!m) return null;
    return { likes: m.like_count ?? 0, reposts: m.retweet_count ?? 0, quotes: m.quote_count ?? 0, replies: m.reply_count ?? 0 };
  }

  async engagement(
    post: PlatformPost,
    dbPostId?: string,
    onProgress?: EngagementProgress,
    skip: ReadonlySet<EngagementType> = new Set(),
  ): Promise<EngagementFetchResult> {
    requireGate(gates.liveEngagement(), "X_LIVE_ENGAGEMENT");
    const id = post.platformPostId;
    const pid = dbPostId ?? `x:${id}`;
    const engaged: EngagedProfile[] = [];
    /** Adds a page of people and reports it. */
    const add = async (type: EngagementType, batch: EngagedProfile[]) => {
      engaged.push(...batch);
      await onProgress?.(type, batch);
    };

    // Likers: hard-capped at 100 per post by X. One request, no attempt to go beyond it.
    await onProgress?.("like", []);
    const likers: XResponse<XUser[]> =
      skip.has("like") || post.likes === 0
        ? { data: [] }
        : await xGet<XUser[]>(`/tweets/${id}/liking_users`, { max_results: "100", "user.fields": USER_FIELDS }, {
            maxCostUsd: X_PRICING.likingUsersCap * ENGAGER_USER_UNIT,
            bill: "user",
            postId: pid,
          });
    await add("like", (likers.data ?? []).map((u) => ({ type: "like" as const, profile: mapUser(u), occurredAt: null })));

    // Reposters: paginated, 100 per page.
    let token: string | undefined;
    let reposters = 0;
    await onProgress?.("repost", []);
    for (let page = 0; page < PAGE_LIMIT && post.reposts > 0 && !skip.has("repost"); page++) {
      const r = await xGet<XUser[]>(
        `/tweets/${id}/retweeted_by`,
        { max_results: "100", pagination_token: token, "user.fields": USER_FIELDS },
        { maxCostUsd: 100 * ENGAGER_USER_UNIT, bill: "user", postId: pid },
      );
      await add("repost", (r.data ?? []).map((u) => ({ type: "repost" as const, profile: mapUser(u), occurredAt: null })));
      reposters += len(r.data);
      token = r.meta?.next_token;
      if (!token) break;
    }

    // Quote posts with their authors expanded inline.
    token = undefined;
    let quoters = 0;
    await onProgress?.("quote", []);
    for (let page = 0; page < PAGE_LIMIT && post.quotes > 0 && !skip.has("quote"); page++) {
      const r: XResponse<XPost[]> = await xGet<XPost[]>(
        `/tweets/${id}/quote_tweets`,
        { max_results: "100", pagination_token: token, expansions: "author_id", "user.fields": USER_FIELDS, "post.fields": POST_FIELDS },
        {
          maxCostUsd: 100 * (X_PRICING.postRead + X_PRICING.userRead),
          bill: "post",
          postId: pid,
        },
      );
      const users = new Map(((r.includes?.users ?? []) as XUser[]).map((u) => [u.id, u]));
      const batch: EngagedProfile[] = [];
      for (const q of r.data ?? []) {
        const u = q.author_id ? users.get(q.author_id) : undefined;
        if (u) batch.push({ type: "quote", profile: mapUser(u), occurredAt: q.created_at ?? null, text: q.text, refPostId: q.id });
      }
      await add("quote", batch);
      quoters += len(r.data);
      token = r.meta?.next_token;
      if (!token) break;
    }

    // Replies: only reachable through recent search (last 7 days) on pay-per-use.
    const ageDays = (Date.now() - new Date(post.createdAt).getTime()) / 86_400_000;
    // conversation_id returns the whole thread: replies to replies and your own replies too, which is
    // why it can exceed the post's reply_count (direct replies only). Coverage counts distinct people.
    let threadPosts = 0;
    const repliers = new Set<string>();
    await onProgress?.("reply", []);
    if (post.replies > 0 && ageDays <= X_PRICING.recentSearchDays && !skip.has("reply")) {
      token = undefined;
      for (let page = 0; page < PAGE_LIMIT; page++) {
        const r: XResponse<XPost[]> = await xGet<XPost[]>(
          "/tweets/search/recent",
          {
            // -from: leaves out the post author's own replies in the thread: X would bill them and they're never leads.
            query: post.authorId ? `conversation_id:${id} is:reply -from:${post.authorId}` : `conversation_id:${id} is:reply`,
            max_results: "100",
            next_token: token,
            expansions: "author_id",
            "user.fields": USER_FIELDS,
            "post.fields": POST_FIELDS,
          },
          {
            maxCostUsd: 100 * (X_PRICING.postRead + X_PRICING.userRead),
            bill: "post",
            postId: pid,
          },
        );
        const users = new Map(((r.includes?.users ?? []) as XUser[]).map((u) => [u.id, u]));
        const batch: EngagedProfile[] = [];
        for (const q of r.data ?? []) {
          const u = q.author_id ? users.get(q.author_id) : undefined;
          if (u && u.id !== post.authorId) {
            batch.push({ type: "reply", profile: mapUser(u), occurredAt: q.created_at ?? null, text: q.text, refPostId: q.id });
            repliers.add(u.id);
          }
        }
        await add("reply", batch);
        threadPosts += len(r.data);
        token = r.meta?.next_token;
        if (!token) break;
      }
    }

    return {
      engaged,
      coverage: {
        like: { accessible: len(likers.data), note: `X returns at most ${X_PRICING.likingUsersCap} likers per post, all time.` },
        repost: { accessible: reposters, note: "Paginated; protected accounts are omitted by X." },
        quote: { accessible: quoters, note: "Public quote posts only." },
        reply: {
          accessible: repliers.size,
          note:
            ageDays <= X_PRICING.recentSearchDays
              ? `${repliers.size} people across ${threadPosts} posts in the whole thread (incl. replies to replies), via recent search (7-day window). X's reply count only counts direct replies.`
              : "Post is older than 7 days: replies not reachable on pay-per-use.",
        },
      },
    };
  }
}
