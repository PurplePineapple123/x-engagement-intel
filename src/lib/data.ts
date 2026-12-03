import "server-only";
import { db, tx } from "./db";
import { env, gates } from "./config";
import { estimateEngagementImport } from "./costs";
import { LiveXSource } from "./platforms/x/live";
import { SyntheticXSource, SYNTHETIC_POSTS } from "./platforms/x/synthetic";
import { getConnection } from "./platforms/x/oauth";
import { parsePostId } from "./platforms/x/map";
import type { EngagementFetchResult, EngagementSource, EngagementType, PlatformPost, PlatformProfile } from "./platforms/types";

// ---------- mode ----------

export type DataMode = "live" | "synthetic";

export function dataMode(): DataMode {
  return gates.liveOwnReads() && getConnection() ? "live" : "synthetic";
}

export function source(): EngagementSource {
  return dataMode() === "live" ? new LiveXSource() : new SyntheticXSource();
}

// ---------- businesses ----------

export const CLASSIFICATIONS = [
  { value: "potential_customer", label: "Potential customer" },
  { value: "potential_partner", label: "Potential partner" },
  { value: "relevant_relationship", label: "Relevant business relationship" },
  { value: "not_relevant", label: "Not relevant" },
  { value: "insufficient_info", label: "Insufficient information" },
] as const;
export type Classification = (typeof CLASSIFICATIONS)[number]["value"];
export const RELEVANT: Classification[] = ["potential_customer", "potential_partner", "relevant_relationship"];

export interface Business {
  id: number;
  name: string;
  website: string | null;
  product_description: string | null;
  icp: string | null;
  industries: string[];
  buyer_roles: string[];
  secondary_relationships: string[];
  exclusions: string | null;
  is_active: number;
}

type BusinessRow = Omit<Business, "industries" | "buyer_roles" | "secondary_relationships"> & {
  industries: string;
  buyer_roles: string;
  secondary_relationships: string;
};

const parseBiz = (r: BusinessRow): Business => ({
  ...r,
  industries: JSON.parse(r.industries),
  buyer_roles: JSON.parse(r.buyer_roles),
  secondary_relationships: JSON.parse(r.secondary_relationships),
});

export const REDUX_DEFAULT = {
  name: "Redux Payments",
  website: "https://reduxpayments.com",
  product_description:
    "Redux helps subscription businesses recover failed payments and reduce involuntary churn, primarily through Stripe Billing.",
  icp:
    "Consumer subscription software companies, consumer mobile and web apps, and B2C SaaS companies processing recurring subscription payments through Stripe Billing. Typically $3M–$50M ARR, although smaller companies may qualify. Do not assume Stripe Billing usage or revenue without evidence; unknown stays unknown.",
  industries: ["Consumer subscription apps", "Consumer mobile apps", "Consumer web apps", "B2C SaaS"],
  buyer_roles: ["Founder", "CEO", "Head of Growth", "Finance executive", "Payment operations"],
  secondary_relationships: ["App portfolio operators", "Investors in subscription software", "Agencies serving consumer subscription businesses", "Payment infrastructure partners"],
  exclusions: "B2B-only SaaS without consumer subscriptions. Pure consumers with no business role. Do not infer sensitive personal characteristics.",
};

export function ensureSeedBusinesses() {
  const c = db();
  const n = (c.prepare("SELECT COUNT(*) AS n FROM businesses").get() as { n: number }).n;
  if (n > 0) return;
  const ins = c.prepare(
    `INSERT INTO businesses (name, website, product_description, icp, industries, buyer_roles, secondary_relationships, exclusions, is_active)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  );
  const r = REDUX_DEFAULT;
  ins.run(r.name, r.website, r.product_description, r.icp, JSON.stringify(r.industries), JSON.stringify(r.buyer_roles), JSON.stringify(r.secondary_relationships), r.exclusions, 1);
  ins.run("Foodfluence", null, "Placeholder — fill in to test a second ICP.", null, "[]", "[]", "[]", null, 0);
}

export function listBusinesses(): Business[] {
  ensureSeedBusinesses();
  return (db().prepare("SELECT * FROM businesses ORDER BY id").all() as unknown as BusinessRow[]).map(parseBiz);
}

export function activeBusiness(): Business {
  const all = listBusinesses();
  return all.find((b) => b.is_active) ?? all[0];
}

export function saveBusiness(b: Omit<Business, "is_active" | "id"> & { id: number | null }) {
  const c = db();
  const vals = [b.name, b.website, b.product_description, b.icp, JSON.stringify(b.industries), JSON.stringify(b.buyer_roles), JSON.stringify(b.secondary_relationships), b.exclusions];
  if (b.id) {
    c.prepare(
      `UPDATE businesses SET name=?, website=?, product_description=?, icp=?, industries=?, buyer_roles=?, secondary_relationships=?, exclusions=?, updated_at=datetime('now') WHERE id=?`,
    ).run(...vals, b.id);
    return b.id;
  }
  const r = c
    .prepare(`INSERT INTO businesses (name, website, product_description, icp, industries, buyer_roles, secondary_relationships, exclusions) VALUES (?,?,?,?,?,?,?,?)`)
    .run(...vals);
  return Number(r.lastInsertRowid);
}

export function setActiveBusiness(id: number) {
  tx(() => {
    db().prepare("UPDATE businesses SET is_active = 0").run();
    db().prepare("UPDATE businesses SET is_active = 1 WHERE id = ?").run(id);
  });
}

// ---------- posts ----------

function upsertPost(p: PlatformPost, src: DataMode, category: string | null = null) {
  db()
    .prepare(
      `INSERT INTO posts (id, platform, platform_post_id, author_id, text, url, created_at, category, impressions, likes, replies, reposts, quotes, source, fetched_at)
       VALUES (?, 'x', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET text=excluded.text, impressions=excluded.impressions, likes=excluded.likes, replies=excluded.replies,
         reposts=excluded.reposts, quotes=excluded.quotes, fetched_at=excluded.fetched_at,
         category=COALESCE(posts.category, excluded.category)`,
    )
    .run(`x:${p.platformPostId}`, p.platformPostId, p.authorId, p.text, p.url, p.createdAt, category, p.impressions, p.likes, p.replies, p.reposts, p.quotes, src);
}

export async function syncRecentPosts(limit = 20) {
  const s = source();
  const posts = await s.recentPosts(limit);
  tx(() => {
    for (const p of posts) {
      const cat = s.mode === "synthetic" ? (SYNTHETIC_POSTS.find((x) => x.platformPostId === p.platformPostId)?.category ?? null) : null;
      upsertPost(p, s.mode, cat);
    }
  });
  return posts.length;
}

export async function addPostByUrl(input: string) {
  const id = parsePostId(input);
  if (!id) throw new Error("That doesn't look like an X post URL or ID.");
  const existing = db().prepare("SELECT id FROM posts WHERE id = ?").get(`x:${id}`);
  if (existing) return `x:${id}`;
  const p = await source().post(id);
  if (!p) throw new Error("Post not found (or not available in synthetic mode).");
  upsertPost(p, dataMode());
  return `x:${id}`;
}

export function setPostCategory(postId: string, category: string | null) {
  db().prepare("UPDATE posts SET category = ? WHERE id = ?").run(category || null, postId);
}

export interface PostRow {
  id: string;
  platform_post_id: string;
  text: string;
  url: string;
  created_at: string;
  category: string | null;
  impressions: number | null;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  source: DataMode;
  engagement_fetched_at: string | null;
  coverage: string | null;
  accessible: number;
  reviewed: number;
  relevant: number;
  cost: number;
}

export function listPosts(businessId: number, mode: DataMode = dataMode()): PostRow[] {
  const rel = RELEVANT.map((r) => `'${r}'`).join(",");
  return db()
    .prepare(
      `SELECT p.*,
         (SELECT COUNT(DISTINCT e.account_id) FROM engagements e WHERE e.post_id = p.id) AS accessible,
         (SELECT COUNT(DISTINCT e.account_id) FROM engagements e JOIN reviews r ON r.account_id = e.account_id AND r.business_id = ?
            WHERE e.post_id = p.id AND r.classification IS NOT NULL) AS reviewed,
         (SELECT COUNT(DISTINCT e.account_id) FROM engagements e JOIN reviews r ON r.account_id = e.account_id AND r.business_id = ?
            WHERE e.post_id = p.id AND r.classification IN (${rel})) AS relevant,
         (SELECT COALESCE(SUM(c.est_cost_usd),0) FROM api_calls c WHERE c.post_id = p.id AND c.mode = p.source) AS cost
       FROM posts p WHERE p.source = ? ORDER BY p.created_at DESC`,
    )
    .all(businessId, businessId, mode)
    .map((r) => ({ ...r })) as unknown as PostRow[];
}

export function getPost(id: string, businessId: number): PostRow | null {
  return listPosts(businessId, "live").concat(listPosts(businessId, "synthetic")).find((p) => p.id === id) ?? null;
}

export function previewEngagementImport(post: PostRow) {
  return estimateEngagementImport({ likes: post.likes, reposts: post.reposts, quotes: post.quotes, replies: post.replies, createdAt: post.created_at });
}

// ---------- engagement ----------

function upsertAccount(p: PlatformProfile, src: DataMode) {
  // Protected accounts: keep only the id/handle needed for counting; never store their profile content.
  const safe = p.protected ? { ...p, name: null, bio: null, website: null } : p;
  db()
    .prepare(
      `INSERT INTO accounts (id, platform, platform_user_id, username, name, bio, website, avatar_url, followers, verified, protected, source, fetched_at)
       VALUES (?, 'x', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(id) DO UPDATE SET username=excluded.username, name=excluded.name, bio=excluded.bio, website=excluded.website,
         avatar_url=excluded.avatar_url, followers=excluded.followers, verified=excluded.verified, protected=excluded.protected,
         fetched_at=excluded.fetched_at`,
    )
    .run(`x:${safe.platformUserId}`, safe.platformUserId, safe.username, safe.name, safe.bio, safe.website, safe.avatarUrl, safe.followers, safe.verified ? 1 : 0, safe.protected ? 1 : 0, src);
}

export function storeEngagement(postId: string, result: EngagementFetchResult, src: DataMode, via: "historical_lookup" | "activity_event" | "synthetic") {
  tx(() => {
    const ins = db().prepare(
      `INSERT INTO engagements (post_id, account_id, type, source, occurred_at) VALUES (?,?,?,?,?) ON CONFLICT(post_id, account_id, type) DO NOTHING`,
    );
    for (const e of result.engaged) {
      upsertAccount(e.profile, src);
      ins.run(postId, `x:${e.profile.platformUserId}`, e.type, via, e.occurredAt);
    }
    db().prepare("UPDATE posts SET engagement_fetched_at = datetime('now'), coverage = ? WHERE id = ?").run(JSON.stringify(result.coverage), postId);
  });
}

export async function importEngagement(postId: string) {
  const row = db().prepare("SELECT * FROM posts WHERE id = ?").get(postId) as PostRow | undefined;
  if (!row) throw new Error("Unknown post.");
  if (row.source === "live" && !gates.liveEngagement()) {
    throw new Error("Live engagement retrieval is disabled (X_LIVE_ENGAGEMENT=off) until X confirms the use case.");
  }
  const s = row.source === "live" ? new LiveXSource() : new SyntheticXSource();
  const post: PlatformPost = {
    platformPostId: row.platform_post_id,
    authorId: (row as unknown as { author_id: string }).author_id,
    text: row.text,
    url: row.url,
    createdAt: row.created_at,
    impressions: row.impressions,
    likes: row.likes,
    replies: row.replies,
    reposts: row.reposts,
    quotes: row.quotes,
  };
  const result = await s.engagement(post);
  storeEngagement(postId, result, row.source, row.source === "live" ? "historical_lookup" : "synthetic");
  return result.engaged.length;
}

// ---------- audience review ----------

export interface AudienceRow {
  account_id: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  avatar_url: string | null;
  followers: number | null;
  verified: number;
  protected: number;
  fetched_at: string;
  source: DataMode;
  types: string; // comma list
  post_ids: string; // comma list
  classification: Classification | null;
  status: string | null;
  notes: string | null;
  conversations: number;
  opportunities: number;
  stale: number;
}

export function audience(opts: { businessId: number; postId?: string; mode?: DataMode }): AudienceRow[] {
  const mode = opts.mode ?? dataMode();
  const maxAge = env.profileMaxAgeDays();
  const params: (string | number)[] = [maxAge, opts.businessId, opts.businessId, opts.businessId, mode];
  let where = "a.source = ?";
  if (opts.postId) {
    where += " AND e.post_id = ?";
    params.push(opts.postId);
  }
  return db()
    .prepare(
      `SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.avatar_url, a.followers, a.verified, a.protected, a.fetched_at, a.source,
         GROUP_CONCAT(DISTINCT e.type) AS types, GROUP_CONCAT(DISTINCT e.post_id) AS post_ids,
         (a.source = 'live' AND julianday('now') - julianday(a.fetched_at) > ?) AS stale,
         r.classification, r.status, r.notes,
         (SELECT COUNT(*) FROM outcomes o WHERE o.account_id = a.id AND o.business_id = ? AND o.kind = 'conversation') AS conversations,
         (SELECT COUNT(*) FROM outcomes o WHERE o.account_id = a.id AND o.business_id = ? AND o.kind = 'opportunity') AS opportunities
       FROM accounts a
       JOIN engagements e ON e.account_id = a.id
       LEFT JOIN reviews r ON r.account_id = a.id AND r.business_id = ?
       WHERE ${where}
       GROUP BY a.id
       ORDER BY (r.classification IS NULL) DESC, a.followers DESC`,
    )
    .all(...params)
    .map((r) => ({ ...r })) as unknown as AudienceRow[]; // node:sqlite rows have a null prototype; RSC needs plain objects
}

export function setReview(accountId: string, businessId: number, patch: { classification?: string | null; status?: string; notes?: string }) {
  const cur = db().prepare("SELECT * FROM reviews WHERE account_id = ? AND business_id = ?").get(accountId, businessId) as
    | { classification: string | null; status: string; notes: string | null }
    | undefined;
  const classification = patch.classification !== undefined ? patch.classification : (cur?.classification ?? null);
  let status = patch.status ?? cur?.status ?? "unreviewed";
  if (patch.classification && status === "unreviewed") status = "reviewed";
  const notes = patch.notes !== undefined ? patch.notes : (cur?.notes ?? null);
  db()
    .prepare(
      `INSERT INTO reviews (account_id, business_id, classification, status, notes, updated_at) VALUES (?,?,?,?,?,datetime('now'))
       ON CONFLICT(account_id, business_id) DO UPDATE SET classification=excluded.classification, status=excluded.status, notes=excluded.notes, updated_at=excluded.updated_at`,
    )
    .run(accountId, businessId, classification, status, notes);
}

export function addOutcome(accountId: string, businessId: number, kind: "conversation" | "opportunity", note?: string) {
  db().prepare("INSERT INTO outcomes (account_id, business_id, kind, note) VALUES (?,?,?,?)").run(accountId, businessId, kind, note ?? null);
}

export function removeOutcome(accountId: string, businessId: number, kind: "conversation" | "opportunity") {
  db()
    .prepare("DELETE FROM outcomes WHERE id = (SELECT id FROM outcomes WHERE account_id=? AND business_id=? AND kind=? ORDER BY id DESC LIMIT 1)")
    .run(accountId, businessId, kind);
}

// ---------- economics ----------

export interface EconRow {
  key: string;
  label: string;
  posts: number;
  impressions: number;
  engagement: number;
  accessible: number;
  reviewed: number;
  relevant: number;
  per1k: number | null;
  cost: number;
  costPerRelevant: number | null;
  conversations: number;
  opportunities: number;
}

export function economics(businessId: number, mode: DataMode = dataMode()) {
  const posts = listPosts(businessId, mode);
  const rel = RELEVANT.map((r) => `'${r}'`).join(",");
  const outcomesFor = (postIds: string[], kind: string) => {
    if (!postIds.length) return 0;
    const ph = postIds.map(() => "?").join(",");
    // Attribute an outcome to a post when the account engaged with that post.
    return (
      db()
        .prepare(
          `SELECT COUNT(DISTINCT o.id) AS n FROM outcomes o WHERE o.business_id = ? AND o.kind = ?
             AND o.account_id IN (SELECT account_id FROM engagements WHERE post_id IN (${ph}))`,
        )
        .get(businessId, kind, ...postIds) as { n: number }
    ).n;
  };
  const relevantDistinct = (postIds: string[]) => {
    if (!postIds.length) return 0;
    const ph = postIds.map(() => "?").join(",");
    return (
      db()
        .prepare(
          `SELECT COUNT(DISTINCT e.account_id) AS n FROM engagements e JOIN reviews r ON r.account_id=e.account_id AND r.business_id=?
           WHERE e.post_id IN (${ph}) AND r.classification IN (${rel})`,
        )
        .get(businessId, ...postIds) as { n: number }
    ).n;
  };
  const group = (key: string, label: string, ps: PostRow[]): EconRow => {
    const impressions = ps.reduce((s, p) => s + (p.impressions ?? 0), 0);
    const relevant = relevantDistinct(ps.map((p) => p.id));
    const cost = ps.reduce((s, p) => s + p.cost, 0);
    return {
      key,
      label,
      posts: ps.length,
      impressions,
      engagement: ps.reduce((s, p) => s + p.likes + p.replies + p.reposts + p.quotes, 0),
      accessible: ps.reduce((s, p) => s + p.accessible, 0),
      reviewed: ps.reduce((s, p) => s + p.reviewed, 0),
      relevant,
      per1k: impressions ? (relevant / impressions) * 1000 : null,
      cost,
      costPerRelevant: relevant ? cost / relevant : null,
      conversations: outcomesFor(ps.map((p) => p.id), "conversation"),
      opportunities: outcomesFor(ps.map((p) => p.id), "opportunity"),
    };
  };
  const cats = [
    { key: "broad", label: "Broad / viral" },
    { key: "industry", label: "Industry (subscriptions, payments, SaaS)" },
    { key: "product", label: "Redux product / educational" },
    { key: "uncategorized", label: "Uncategorized" },
  ];
  // Only posts whose engagement has been retrieved count toward the comparison.
  const analysed = posts.filter((p) => p.engagement_fetched_at);
  const byCategory = cats
    .map((c) => group(c.key, c.label, analysed.filter((p) => (p.category ?? "uncategorized") === c.key)))
    .filter((g) => g.posts > 0);
  return { byCategory, total: group("total", "All analysed posts", analysed), byPost: analysed.map((p) => group(p.id, p.text, [p])) };
}

export function costLedger(mode: DataMode, limit = 50) {
  return db().prepare("SELECT * FROM api_calls WHERE mode = ? ORDER BY id DESC LIMIT ?").all(mode, limit) as unknown as {
    id: number;
    at: string;
    endpoint: string;
    status: number | null;
    post_reads: number;
    user_reads: number;
    owned_reads: number;
    events: number;
    est_cost_usd: number;
    note: string | null;
  }[];
}

// ---------- compliance ----------

/** Removes one account everywhere (e.g. X reports it deleted/suspended, or the person asks). */
export function deleteAccount(platformUserId: string) {
  db().prepare("DELETE FROM accounts WHERE id = ?").run(`x:${platformUserId}`);
}

export function deletePostAndEngagement(platformPostId: string) {
  db().prepare("DELETE FROM posts WHERE id = ?").run(`x:${platformPostId}`);
  db().prepare("DELETE FROM accounts WHERE id NOT IN (SELECT DISTINCT account_id FROM engagements)").run();
}

/** Purge every piece of X content for a mode (used on disconnect / access termination). */
export function purgeXData(mode: DataMode) {
  tx(() => {
    db().prepare("DELETE FROM posts WHERE source = ?").run(mode);
    db().prepare("DELETE FROM accounts WHERE source = ?").run(mode);
    db().prepare("DELETE FROM webhook_events").run();
  });
}

export function resetSynthetic() {
  purgeXData("synthetic");
  db().prepare("DELETE FROM api_calls WHERE mode = 'synthetic'").run();
}

export type { EngagementType };
