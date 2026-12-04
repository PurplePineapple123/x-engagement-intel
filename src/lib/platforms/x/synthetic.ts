import "server-only";
import { recordCall } from "@/lib/costs";
import { ENGAGER_USER_UNIT, X_PRICING } from "./pricing";
import type { EngagedProfile, EngagementFetchResult, EngagementProgress, EngagementSource, EngagementType, FollowerPage, PlatformPost, PlatformProfile, PostCounts } from "../types";

/**
 * Synthetic X data for building and testing without credentials or approval.
 * Every handle starts with "demo_" and every website uses a reserved .example domain,
 * so nothing here maps to a real person or company.
 * Behaviour mirrors the real API's limits: 100-liker cap, 7-day reply search window.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Archetype = {
  key: string;
  weight: { broad: number; industry: number; product: number };
  bios: string[];
  site?: boolean;
  followers: [number, number];
};

const ARCHETYPES: Archetype[] = [
  {
    key: "consumer_app_founder",
    weight: { broad: 2, industry: 10, product: 12 },
    bios: [
      "Founder & CEO @ {co}. Habit tracking app, 400k downloads. Bootstrapped.",
      "Building {co} — subscription meditation app for iOS + Android.",
      "Co-founder {co}. Language learning app. Previously growth at a fitness app.",
      "CEO at {co}, a consumer subscription app for runners. We're hiring.",
    ],
    site: true,
    followers: [800, 25000],
  },
  {
    key: "b2c_saas_growth",
    weight: { broad: 2, industry: 9, product: 8 },
    bios: [
      "Head of Growth @ {co}. Retention, pricing, paywalls.",
      "VP Growth at {co} (consumer SaaS). Writing about subscription metrics.",
      "Lifecycle + monetization lead at {co}. Opinions are mine.",
    ],
    site: true,
    followers: [500, 12000],
  },
  {
    key: "finance_payments_ops",
    weight: { broad: 1, industry: 7, product: 9 },
    bios: [
      "Payments ops @ {co}. Stripe Billing, dunning, chargebacks.",
      "CFO at {co}. Subscription finance nerd.",
      "Revenue operations at {co}. Billing systems and reconciliation.",
    ],
    site: true,
    followers: [200, 4000],
  },
  {
    key: "app_portfolio_operator",
    weight: { broad: 1, industry: 5, product: 4 },
    bios: ["We acquire and grow subscription apps. Portfolio of 14 apps @ {co}.", "Operator. Buying profitable mobile apps via {co}."],
    site: true,
    followers: [1500, 30000],
  },
  {
    key: "investor",
    weight: { broad: 2, industry: 5, product: 3 },
    bios: ["Partner @ {co}. Investing in consumer subscription software.", "Angel investor. Consumer apps, fintech. LP at {co}."],
    site: true,
    followers: [2000, 60000],
  },
  {
    key: "agency",
    weight: { broad: 1, industry: 4, product: 3 },
    bios: ["Founder of {co}, a growth agency for subscription apps.", "Paywall & onboarding design studio — {co}."],
    site: true,
    followers: [400, 9000],
  },
  {
    key: "payments_partner",
    weight: { broad: 0.5, industry: 4, product: 4 },
    bios: ["Partnerships @ {co} (payments infrastructure).", "BD at {co}. Billing and subscription management platform."],
    site: true,
    followers: [600, 15000],
  },
  {
    key: "b2b_saas_founder",
    weight: { broad: 3, industry: 5, product: 3 },
    bios: ["Founder @ {co}, B2B analytics for warehouses.", "CEO at {co}. Sales tooling for enterprise teams.", "Building {co} — dev tools for data pipelines."],
    site: true,
    followers: [300, 20000],
  },
  {
    key: "indie_hacker",
    weight: { broad: 4, industry: 4, product: 3 },
    bios: ["Indie hacker. Shipping small apps. $4k MRR.", "Solo dev building in public. 3 apps, 1 working.", "Making a budgeting app on weekends."],
    site: false,
    followers: [100, 6000],
  },
  {
    key: "photographer",
    weight: { broad: 14, industry: 0.3, product: 0.1 },
    bios: ["Landscape photographer. Texas skies.", "Sunsets, film cameras, coffee.", "Austin based. Shooting golden hour every day."],
    site: false,
    followers: [50, 9000],
  },
  {
    key: "consumer",
    weight: { broad: 20, industry: 1, product: 0.5 },
    bios: ["dog dad. tacos. ATX", "Nurse. Runner. Mom of 2.", "just here for the vibes", "UT '19 🤘", "", "music, hiking, and bad puns"],
    site: false,
    followers: [10, 1500],
  },
  {
    key: "crypto",
    weight: { broad: 5, industry: 1, product: 0.3 },
    bios: ["gm. building onchain.", "Trader. Not financial advice."],
    site: false,
    followers: [100, 20000],
  },
  {
    key: "pseudonymous",
    weight: { broad: 6, industry: 2, product: 1 },
    bios: ["anon. thoughts on tech.", "👀", "shitposting professionally"],
    site: false,
    followers: [20, 50000],
  },
];

const FIRST = ["Avery", "Jordan", "Riley", "Sam", "Taylor", "Morgan", "Casey", "Jamie", "Drew", "Quinn", "Reese", "Rowan", "Skyler", "Emerson", "Harper", "Parker", "Logan", "Kai", "Noa", "Remy", "Sage", "Blake", "Dakota", "Ellis", "Finley", "Hayden", "Jules", "Lane", "Marlow", "Oakley"];
const LAST = ["Ames", "Brook", "Calder", "Dane", "Ellery", "Frost", "Gale", "Hollis", "Ives", "Jett", "Keene", "Lark", "Marsh", "North", "Orr", "Pike", "Quill", "Reed", "Stone", "Thorne", "Vale", "West", "York", "Zell"];
const CO = ["Fitloop", "Calmly", "Lingo Lab", "Stride", "Habitly", "Pocketbook", "Snapcook", "Moodline", "Sleepwell", "Tunebox", "Petpal", "Readr", "Fastlane", "Glowup", "Plantly", "Quizzy", "Budgetly", "Yogaflow", "Chessmate", "Notewise", "Paygrid", "Billstack", "Northwind Capital", "Cedar Ventures", "Paywall Studio", "Retain Co"];

export interface SyntheticAccount extends PlatformProfile {
  archetype: string;
}

const NOW = Date.now();
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

export const SYNTHETIC_ME: PlatformProfile = {
  platformUserId: "1000000000000000001",
  username: "demo_philip",
  name: "Demo account (synthetic)",
  bio: "Synthetic stand-in for the connected account.",
  website: "https://redux.example",
  avatarUrl: null,
  followers: 4200,
  verified: false,
  protected: false,
};

export const SYNTHETIC_POSTS: (PlatformPost & { category: "broad" | "industry" | "product" | null })[] = [
  {
    platformPostId: "2000000000000000001",
    authorId: SYNTHETIC_ME.platformUserId,
    text: "Austin sunsets never get old. Shot this from the pedestrian bridge tonight 🌅",
    url: "https://x.com/demo_philip/status/2000000000000000001",
    createdAt: daysAgo(12),
    impressions: 18000,
    likes: 635,
    replies: 22,
    reposts: 14,
    quotes: 3,
    category: "broad",
  },
  {
    platformPostId: "2000000000000000002",
    authorId: SYNTHETIC_ME.platformUserId,
    text: "20–40% of subscription churn is involuntary: expired cards, insufficient funds, bank declines. Most apps never look at it. Thread on how to measure yours in Stripe 👇",
    url: "https://x.com/demo_philip/status/2000000000000000002",
    createdAt: daysAgo(4),
    impressions: 4200,
    likes: 88,
    replies: 19,
    reposts: 11,
    quotes: 4,
    category: "industry",
  },
  {
    platformPostId: "2000000000000000003",
    authorId: SYNTHETIC_ME.platformUserId,
    text: "How Redux recovered 31% of failed Stripe Billing payments for a consumer app in 60 days, and what we changed in their retry schedule.",
    url: "https://x.com/demo_philip/status/2000000000000000003",
    createdAt: daysAgo(2),
    impressions: 1900,
    likes: 41,
    replies: 9,
    reposts: 5,
    quotes: 2,
    category: "product",
  },
  {
    platformPostId: "2000000000000000004",
    authorId: SYNTHETIC_ME.platformUserId,
    text: "Hot take: annual plans hide your churn problem, they don't fix it.",
    url: "https://x.com/demo_philip/status/2000000000000000004",
    createdAt: daysAgo(20),
    impressions: 2600,
    likes: 57,
    replies: 14,
    reposts: 6,
    quotes: 1,
    category: null,
  },
];

function buildPool(): SyntheticAccount[] {
  const r = rng(42);
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const pool: SyntheticAccount[] = [];
  let n = 0;
  for (const a of ARCHETYPES) {
    const count = a.key === "consumer" ? 220 : a.key === "photographer" ? 70 : a.key === "pseudonymous" ? 40 : 28;
    for (let i = 0; i < count; i++) {
      n++;
      const first = pick(FIRST);
      const last = pick(LAST);
      const co = pick(CO);
      const anon = a.key === "pseudonymous" || a.key === "crypto";
      const slug = co.toLowerCase().replace(/[^a-z]/g, "");
      const [lo, hi] = a.followers;
      pool.push({
        archetype: a.key,
        platformUserId: String(3000000000000000000n + BigInt(n)),
        username: `demo_${anon ? "anon" : first.toLowerCase()}${n}`,
        name: anon ? pick(["🌙", "nightowl", "builder", "degen", "observer"]) : `${first} ${last}`,
        bio: pick(a.bios).replace("{co}", co) || null,
        website: a.site && r() > 0.2 ? `https://${slug}.example` : null,
        avatarUrl: null,
        followers: Math.round(lo + (hi - lo) * r() ** 2),
        verified: r() > 0.85,
        protected: r() > 0.97,
      });
    }
  }
  return pool;
}

const POOL = buildPool();

function sampleEngagers(category: "broad" | "industry" | "product" | null, count: number, seed: number, exclude: Set<string>) {
  const r = rng(seed);
  const cat = category ?? "industry";
  const out: SyntheticAccount[] = [];
  const weights = ARCHETYPES.map((a) => a.weight[cat]);
  const total = weights.reduce((s, w) => s + w, 0);
  let guard = 0;
  while (out.length < count && guard++ < count * 50) {
    let x = r() * total;
    let idx = 0;
    while (x > weights[idx]) x -= weights[idx++];
    const arche = ARCHETYPES[idx].key;
    const candidates = POOL.filter((p) => p.archetype === arche && !exclude.has(p.platformUserId));
    if (!candidates.length) continue;
    const c = candidates[Math.floor(r() * candidates.length)];
    exclude.add(c.platformUserId);
    out.push(c);
  }
  return out;
}

/**
 * Synthetic followers: a fixed slice of the pool, newest first. Each check that starts from the first
 * page adds a few new followers, so the demo shows "new since last check".
 */
const FOLLOWER_ORDER = (() => {
  const r = rng(7);
  const xs = POOL.filter((p) => p.archetype !== "consumer" || r() > 0.6);
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
})();
let followerChecks = 0;
/** Per competitor: how many checks have started from the first page. */
const competitorFollowerChecks = new Map<string, number>();
export function resetSyntheticFollowersForTests() {
  followerChecks = 0;
  competitorFollowerChecks.clear();
}
/** A competitor's followers: its own shuffle of the pool (seeded by its id), oldest at the end. */
function competitorFollowerOrder(platformUserId: string) {
  const r = rng(Number(BigInt(platformUserId) % 100000n) + 11);
  const xs = POOL.filter((p) => p.archetype !== "consumer" || r() > 0.5);
  for (let i = xs.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
}

export class SyntheticXSource implements EngagementSource {
  readonly platform = "x" as const;
  readonly mode = "synthetic" as const;

  async me() {
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/me", status: 200, usage: { userReads: 1 } });
    return SYNTHETIC_ME;
  }

  async recentPosts(limit: number, since?: Date, until?: Date) {
    const posts = SYNTHETIC_POSTS.filter((p) => (!since || new Date(p.createdAt) >= since) && (!until || new Date(p.createdAt) < until)).slice(0, limit);
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/:id/tweets", status: 200, usage: { ownedReads: posts.length } });
    return posts;
  }

  async post(id: string) {
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /tweets/:id", status: 200, usage: { postReads: 1 } });
    return SYNTHETIC_POSTS.find((p) => p.platformPostId === id) ?? null;
  }

  async userByUsername(username: string): Promise<PlatformProfile | null> {
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/by/username/:username", status: 200, usage: { userReads: 1 } });
    const h = username.toLowerCase();
    const n = [...h].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 100000;
    return {
      platformUserId: String(4000000000000000000n + BigInt(n)),
      username: h,
      name: h.replace(/[_\d]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || h,
      bio: "Demo competitor account (synthetic data).",
      website: null,
      avatarUrl: null,
      followers: 5000 + (n % 90000),
      verified: n % 3 === 0,
      protected: false,
    };
  }

  async searchUsers(query: string, maxResults: number): Promise<PlatformProfile[]> {
    const base = query.toLowerCase().replace(/[^a-z0-9_]+/g, "").slice(0, 10) || "acct";
    const handles = [base, `${base}hq`, `${base}_app`, `get${base}`, `${base}labs`, `the${base}`].slice(0, maxResults);
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/search", status: 200, usage: { userReads: handles.length } });
    return Promise.all(handles.map(async (h) => (await this.userByUsernameQuiet(h))!));
  }

  /** userByUsername without its own ledger row (search already recorded the reads). */
  private async userByUsernameQuiet(h: string): Promise<PlatformProfile | null> {
    const n = [...h].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 100000;
    return {
      platformUserId: String(4000000000000000000n + BigInt(n)),
      username: h,
      name: h.replace(/[_\d]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim() || h,
      bio: "Demo account (synthetic data).",
      website: null,
      avatarUrl: null,
      followers: 5000 + (n % 90000),
      verified: n % 3 === 0,
      protected: false,
    };
  }

  async userPosts(user: { platformUserId: string; username: string }, limit: number, until?: Date): Promise<PlatformPost[]> {
    const r = rng(Number(user.platformUserId.slice(-6)));
    const texts = [
      "We just shipped our biggest update of the year. Here's what changed and why.",
      "Hot take: most subscription apps lose more revenue to failed payments than to cancellations.",
      "Thank you to the 10,000 teams now using us every day.",
      "Hiring: senior growth engineer. Remote friendly. DM me.",
      "The pricing page experiment that lifted our trial-to-paid by 18%.",
      "Customer story: how a 12-person app studio cut churn in half.",
      "Our founder on what we got wrong in year one.",
      "Black Friday numbers are in. Thread below.",
    ];
    const end = until ? until.getTime() : NOW;
    const posts: PlatformPost[] = [];
    for (let i = 0; i < Math.min(limit, 12); i++) {
      const created = new Date(end - (i * 1.6 + r() * 1.2 + 0.2) * 86_400_000);
      const likes = Math.round(40 + r() ** 2 * 900);
      const id = (BigInt(user.platformUserId.slice(-6)) * 1000000000000n + BigInt(Math.floor(created.getTime() / 1000))).toString();
      posts.push({
        platformPostId: id,
        authorId: user.platformUserId,
        text: texts[(i + Math.floor(r() * texts.length)) % texts.length],
        url: `https://x.com/${user.username}/status/${id}`,
        createdAt: created.toISOString(),
        impressions: likes * Math.round(40 + r() * 60),
        likes,
        replies: Math.round(likes * (0.03 + r() * 0.08)),
        reposts: Math.round(likes * (0.02 + r() * 0.06)),
        quotes: Math.round(likes * r() * 0.02),
      });
    }
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/:id/tweets", status: 200, usage: { postReads: posts.length } });
    return posts;
  }


  async followers(maxResults: number, paginationToken?: string): Promise<FollowerPage> {
    if (!paginationToken) followerChecks++;
    // Oldest followers sit at the end of FOLLOWER_ORDER; each check reveals 6 more from the front.
    const total = Math.min(FOLLOWER_ORDER.length, 140 + (followerChecks - 1) * 6);
    const list = FOLLOWER_ORDER.slice(FOLLOWER_ORDER.length - total);
    const start = Number(paginationToken ?? 0);
    const page = list.slice(start, start + maxResults).map(({ archetype, ...p }) => (void archetype, p));
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/:id/followers", status: 200, usage: { ownedReads: page.length } });
    const next = start + maxResults;
    return { profiles: page, nextToken: next < list.length ? String(next) : undefined };
  }

  async followersOf(user: { platformUserId: string; username: string }, maxResults: number, paginationToken?: string): Promise<FollowerPage> {
    const checks = (competitorFollowerChecks.get(user.platformUserId) ?? 0) + (paginationToken ? 0 : 1);
    competitorFollowerChecks.set(user.platformUserId, checks);
    // Each check that starts from the first page reveals 4 more followers at the front.
    const order = competitorFollowerOrder(user.platformUserId);
    const total = Math.min(order.length, 120 + (checks - 1) * 4);
    const list = order.slice(order.length - total);
    const start = Number(paginationToken ?? 0);
    const page = list.slice(start, start + maxResults).map(({ archetype, ...p }) => (void archetype, p));
    await recordCall({ platform: "x", mode: "synthetic", endpoint: "GET /users/:id/followers", status: 200, usage: { userReads: page.length } });
    const next = start + maxResults;
    return { profiles: page, nextToken: next < list.length ? String(next) : undefined };
  }

  async metrics(id: string): Promise<PostCounts | null> {
    const p = SYNTHETIC_POSTS.find((s) => s.platformPostId === id);
    return p ? { likes: p.likes, reposts: p.reposts, quotes: p.quotes, replies: p.replies } : null;
  }

  async engagement(post: PlatformPost, dbPostId?: string, onProgress?: EngagementProgress): Promise<EngagementFetchResult> {
    const sp = SYNTHETIC_POSTS.find((p) => p.platformPostId === post.platformPostId);
    const category = sp?.category ?? null;
    const seed = Number(post.platformPostId.slice(-4));
    const seen = new Set<string>();
    const pid = dbPostId ?? `x:${post.platformPostId}`;
    const ageDays = (NOW - new Date(post.createdAt).getTime()) / 86_400_000;

    const visible = (n: number, s: number) => sampleEngagers(category, n, seed + s, seen).filter((a) => !a.protected);
    const likers = visible(Math.min(post.likes, X_PRICING.likingUsersCap), 1);
    const reposters = visible(post.reposts, 2);
    const quoters = visible(post.quotes, 3);
    const repliers = ageDays <= X_PRICING.recentSearchDays ? visible(post.replies, 4) : [];

    const log = (endpoint: string, usage: { userReads?: number; postReads?: number }) =>
      recordCall({ platform: "x", mode: "synthetic", endpoint, status: 200, usage, postId: pid });
    await log("GET /tweets/:id/liking_users", { userReads: likers.length });
    if (post.reposts) await log("GET /tweets/:id/retweeted_by", { userReads: reposters.length });
    if (post.quotes) await log("GET /tweets/:id/quote_tweets", { postReads: quoters.length, userReads: quoters.length });
    if (repliers.length) await log("GET /tweets/search/recent", { postReads: repliers.length, userReads: repliers.length });

    const tag = (type: EngagementType, list: SyntheticAccount[]): EngagedProfile[] =>
      list.map(({ archetype, ...profile }) => (void archetype, { type, profile, occurredAt: null }));
    if (onProgress) {
      // Report signal by signal like a live scan. SYNTHETIC_SCAN_DELAY_MS slows it down to preview the progress UI.
      const pause = Number(process.env.SYNTHETIC_SCAN_DELAY_MS) || 0;
      const steps: [EngagementType, SyntheticAccount[]][] = [["like", likers], ["repost", reposters], ["quote", quoters], ["reply", repliers]];
      for (const [type, list] of steps) {
        await onProgress(type, []);
        if (pause) await new Promise((r) => setTimeout(r, pause));
        await onProgress(type, tag(type, list));
      }
    }

    return {
      engaged: [...tag("like", likers), ...tag("repost", reposters), ...tag("quote", quoters), ...tag("reply", repliers)],
      coverage: {
        like: { accessible: likers.length, note: `X returns at most ${X_PRICING.likingUsersCap} likers per post, all time.` },
        repost: { accessible: reposters.length, note: "Protected accounts are omitted." },
        quote: { accessible: quoters.length, note: "Public quote posts only." },
        reply: {
          accessible: repliers.length,
          note: ageDays <= X_PRICING.recentSearchDays ? "Via recent search (7-day window)." : "Post is older than 7 days: replies not reachable on pay-per-use.",
        },
      },
    };
  }
}

/** Cost per engaged user, exposed for UI copy. */
export const SYNTHETIC_UNIT = ENGAGER_USER_UNIT;
