import "server-only";
import { one, q, tx } from "./db";
import { SQL_NOW } from "./schema";
import { env, gates } from "./config";
import { estimateEngagementImport } from "./costs";
import { snapshotBalance } from "./platforms/x/balance";
import { LiveXSource } from "./platforms/x/live";
import { SyntheticXSource, SYNTHETIC_POSTS } from "./platforms/x/synthetic";
import { getConnection } from "./platforms/x/oauth";
import { requireUser, runAsUser } from "./session";
import { bioHandles } from "./web";
import { parsePostId } from "./platforms/x/map";
import type { EngagedProfile, EngagementFetchResult, EngagementSource, EngagementType, PlatformPost, PlatformProfile, PostCounts } from "./platforms/types";
import type { Queryable } from "./db";

// ---------- mode ----------

export type DataMode = "live" | "synthetic";

/** Every query below is scoped to the signed-in user. */
const me = async () => (await requireUser()).id;

export async function dataMode(): Promise<DataMode> {
  return gates.liveOwnReads() && (await getConnection()) ? "live" : "synthetic";
}

export async function source(): Promise<EngagementSource> {
  return (await dataMode()) === "live" ? new LiveXSource() : new SyntheticXSource();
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
  /** Enrichment rules, one per line: `condition => points` or `condition => discard`. */
  enrich_rules: string | null;
  enrich_threshold: number | null;
  enrich_keywords: string | null;
  enrich_keyword_points: number | null;
  /** Not stored: tracked competitors' company names, filled in when scoring. */
  competitors?: string[];
}

type BusinessRow = Omit<Business, "industries" | "buyer_roles" | "secondary_relationships"> & {
  industries: string;
  buyer_roles: string;
  secondary_relationships: string;
};

const parseBiz = (r: BusinessRow): Business => ({
  ...r,
  enrich_threshold: r.enrich_threshold == null ? null : Number(r.enrich_threshold),
  enrich_keyword_points: r.enrich_keyword_points == null ? null : Number(r.enrich_keyword_points),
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

/** First visit: admins get the Redux example, everyone else a blank business to fill in. */
export async function ensureSeedBusinesses(ownerId: string, admin: boolean) {
  await tx(async (t) => {
    await t.query("SELECT pg_advisory_xact_lock(727275)");
    const [{ n }] = await t.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM businesses WHERE owner_id = $1", [ownerId]);
    if (n > 0) return;
    const ins = `INSERT INTO businesses (name, website, product_description, icp, industries, buyer_roles, secondary_relationships, exclusions, is_active, owner_id)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`;
    const r = REDUX_DEFAULT;
    if (admin) {
      await t.query(ins, [r.name, r.website, r.product_description, r.icp, JSON.stringify(r.industries), JSON.stringify(r.buyer_roles), JSON.stringify(r.secondary_relationships), r.exclusions, 1, ownerId]);
    } else {
      await t.query(ins, ["My business", null, null, null, "[]", "[]", "[]", null, 1, ownerId]);
    }
  });
}

export async function listBusinesses(): Promise<Business[]> {
  const u = await requireUser();
  const sql = "SELECT * FROM businesses WHERE owner_id = $1 ORDER BY id";
  let rows = await q<BusinessRow>(sql, [u.id]);
  if (!rows.length) {
    await ensureSeedBusinesses(u.id, Boolean(u.is_admin));
    rows = await q<BusinessRow>(sql, [u.id]);
  }
  // The Redux example ships with starter enrichment rules; other businesses write their own.
  const redux = rows.filter((r) => r.name === REDUX_DEFAULT.name && r.enrich_rules == null);
  if (redux.length) {
    const { DEFAULT_RULES, DEFAULT_KEYWORDS } = await import("./enrichment");
    for (const r of redux) {
      await q("UPDATE businesses SET enrich_rules=$1, enrich_keywords=$2, enrich_threshold=8, enrich_keyword_points=3 WHERE id=$3", [DEFAULT_RULES, DEFAULT_KEYWORDS, r.id]);
      Object.assign(r, { enrich_rules: DEFAULT_RULES, enrich_keywords: DEFAULT_KEYWORDS, enrich_threshold: 8, enrich_keyword_points: 3 });
    }
  }
  return rows.map(parseBiz);
}

export async function activeBusiness(): Promise<Business> {
  const all = await listBusinesses();
  return all.find((b) => b.is_active) ?? all[0];
}

export async function saveBusiness(b: Omit<Business, "is_active" | "id"> & { id: number | null }) {
  const vals = [b.name, b.website, b.product_description, b.icp, JSON.stringify(b.industries), JSON.stringify(b.buyer_roles), JSON.stringify(b.secondary_relationships), b.exclusions,
    b.enrich_rules, b.enrich_threshold, b.enrich_keywords, b.enrich_keyword_points];
  if (b.id) {
    await q(
      `UPDATE businesses SET name=$1, website=$2, product_description=$3, icp=$4, industries=$5, buyer_roles=$6, secondary_relationships=$7, exclusions=$8,
         enrich_rules=$9, enrich_threshold=$10, enrich_keywords=$11, enrich_keyword_points=$12, updated_at=${SQL_NOW} WHERE id=$13 AND owner_id=$14`,
      [...vals, b.id, await me()],
    );
    return b.id;
  }
  const r = await one<{ id: number }>(
    `INSERT INTO businesses (name, website, product_description, icp, industries, buyer_roles, secondary_relationships, exclusions,
       enrich_rules, enrich_threshold, enrich_keywords, enrich_keyword_points, owner_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [...vals, await me()],
  );
  return r!.id;
}

export async function setActiveBusiness(id: number) {
  const owner = await me();
  await tx(async (t) => {
    if (!(await t.query("SELECT id FROM businesses WHERE id = $1 AND owner_id = $2", [id, owner])).length) throw new Error("Unknown business.");
    await t.query("UPDATE businesses SET is_active = 0 WHERE owner_id = $1", [owner]);
    await t.query("UPDATE businesses SET is_active = 1 WHERE id = $1", [id]);
  });
}

/**
 * Deletes one of the owner's businesses. Its reviews, AI verdicts, outcomes and enrichments go with it
 * (ON DELETE CASCADE); progress rows and competitor suggestions have no foreign key, so they're cleared here.
 * The last business can't be deleted. If the active one goes, the oldest remaining becomes active.
 * Returns the name of the business that is active afterwards.
 */
export async function deleteBusiness(id: number): Promise<string> {
  const owner = await me();
  return tx(async (t) => {
    const all = await t.query<{ id: number; name: string; is_active: number }>("SELECT id, name, is_active FROM businesses WHERE owner_id = $1 ORDER BY id", [owner]);
    const target = all.find((b) => b.id === id);
    if (!target) throw new Error("Unknown business.");
    const rest = all.filter((b) => b.id !== id);
    if (!rest.length) throw new Error("You need at least one business.");
    await t.query("DELETE FROM enrich_progress WHERE business_id = $1", [id]);
    await t.query("DELETE FROM competitor_suggestions WHERE business_id = $1 AND owner_id = $2", [id, owner]);
    await t.query("DELETE FROM businesses WHERE id = $1 AND owner_id = $2", [id, owner]);
    const next = rest.find((b) => b.is_active) ?? rest[0];
    if (!rest.some((b) => b.is_active)) await t.query("UPDATE businesses SET is_active = 1 WHERE id = $1", [next.id]);
    return next.name;
  });
}

// ---------- posts ----------

async function upsertPost(
  t: Queryable,
  p: PlatformPost,
  src: DataMode,
  ownerId: string,
  category: string | null = null,
  competitorId: number | null = null,
  id?: string,
) {
  await t.query(
    `INSERT INTO posts (id, platform, platform_post_id, author_id, text, url, created_at, category, impressions, likes, replies, reposts, quotes, source, owner_id, media, fetched_at, media_checked, competitor_id, first_seen_at)
     VALUES ($1, 'x', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, ${SQL_NOW}, 1, $16, ${SQL_NOW})
     ON CONFLICT(id) DO UPDATE SET text=excluded.text, impressions=excluded.impressions, likes=excluded.likes, replies=excluded.replies,
       reposts=excluded.reposts, quotes=excluded.quotes, fetched_at=excluded.fetched_at, media=COALESCE(excluded.media, posts.media), media_checked=1,
       category=COALESCE(posts.category, excluded.category), owner_id=COALESCE(posts.owner_id, excluded.owner_id)`,
    [
      id ?? (competitorId ? competitorPostId(ownerId, p.platformPostId) : `x:${p.platformPostId}`),
      p.platformPostId, p.authorId, p.text, p.url, p.createdAt, category, p.impressions, p.likes, p.replies, p.reposts, p.quotes, src, ownerId,
      p.media?.length ? JSON.stringify(p.media) : null, competitorId,
    ],
  );
}

/** Live posts synced before images were stored (they need one re-read to pick up their media). */
export async function postsMissingMedia() {
  const r = await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM posts WHERE owner_id = $1 AND source = 'live' AND media_checked = 0 AND competitor_id IS NULL", [await me()]);
  return Number(r?.n ?? 0);
}

/**
 * One-time catch-up: re-read the posts synced before images were stored, so their photos and
 * video thumbnails show. Reads at most 100 of your own posts (owned reads, about a cent).
 */
export async function backfillPostMedia() {
  const owner = await me();
  const oldest = await one<{ created_at: string }>(
    "SELECT MIN(created_at) AS created_at FROM posts WHERE owner_id = $1 AND source = 'live' AND media_checked = 0 AND competitor_id IS NULL",
    [owner],
  );
  if (!oldest?.created_at || (await dataMode()) !== "live") return 0;
  const since = new Date(new Date(oldest.created_at).getTime() - 1000);
  const inWindow = await one<{ n: number }>("SELECT COUNT(*)::int AS n FROM posts WHERE owner_id = $1 AND source = 'live' AND created_at >= $2 AND competitor_id IS NULL", [
    owner,
    since.toISOString(),
  ]);
  const n = await syncRecentPosts(Math.min(100, Number(inWindow?.n ?? 0) + 5), since);
  // Anything X didn't return (deleted, or past the 100 cap) is not retried on every page load.
  await q("UPDATE posts SET media_checked = 1 WHERE owner_id = $1 AND source = 'live' AND media_checked = 0 AND competitor_id IS NULL", [owner]);
  return n;
}

/** The next page back in time: posts older than the oldest one already synced. */
export async function syncOlderPosts(limit = 20) {
  const oldest = await one<{ created_at: string }>("SELECT MIN(created_at) AS created_at FROM posts WHERE owner_id = $1 AND source = $2 AND competitor_id IS NULL", [
    await me(),
    await dataMode(),
  ]);
  return syncRecentPosts(limit, undefined, oldest?.created_at ? new Date(oldest.created_at) : undefined);
}

export async function syncRecentPosts(limit = 20, since?: Date, until?: Date) {
  const owner = await me();
  const s = await source();
  const posts = await s.recentPosts(limit, since, until);
  await tx(async (t) => {
    for (const p of posts) {
      const cat = s.mode === "synthetic" ? (SYNTHETIC_POSTS.find((x) => x.platformPostId === p.platformPostId)?.category ?? null) : null;
      await upsertPost(t, p, s.mode, owner, cat);
    }
  });
  return posts.length;
}

export async function addPostByUrl(input: string) {
  const id = parsePostId(input);
  if (!id) throw new Error("That doesn't look like an X post URL or ID.");
  const owner = await me();
  // Already here: one of their own posts, one they checked before, or a competitor's post they scanned.
  const have = await one<{ id: string }>(
    "SELECT id FROM posts WHERE platform_post_id = $1 AND owner_id = $2 ORDER BY (id = $3) DESC, (competitor_id IS NULL) DESC LIMIT 1",
    [id, owner, `x:${id}`],
  );
  if (have) return have.id;
  const p = await (await source()).post(id);
  if (!p) throw new Error("Post not found (or not available in synthetic mode).");
  // x:<id> is reserved for the author's own copy. Anyone else checking the same post gets a copy of their own,
  // so two people can scan one post, and the author still gets theirs when they sign up and sync.
  const taken = await one<{ owner_id: string | null }>("SELECT owner_id FROM posts WHERE id = $1", [`x:${id}`]);
  const own = p.authorId === owner && (!taken || taken.owner_id === owner);
  const dbId = own ? `x:${id}` : checkedPostId(owner, id);
  await upsertPost({ query: q }, p, await dataMode(), owner, null, null, dbId);
  return dbId;
}

export interface PostRow {
  id: string;
  /** Competitor posts: first found by the latest refresh. */
  fresh?: number;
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
  media: string | null;
  accessible: number;
  reviewed: number;
  relevant: number;
  qualified: number;
  maybe: number;
  cost: number;
  x_cost: number;
  monitor: number;
  monitor_next_at: string | null;
  monitor_last_at: string | null;
  monitor_note: string | null;
  /** Set for a competitor's post: whose it is. */
  competitor_id: number | null;
  comp_username: string | null;
  comp_name: string | null;
  comp_avatar: string | null;
  comp_company: string | null;
}

/** SQL: true when the account replied to or quoted one of the owner's posts after `since`. Likes and reposts carry no time on X, so they don't count. */
export const REENGAGED_SQL = (account: string, owner: string, since: string) => `EXISTS (
  SELECT 1 FROM engagements re JOIN posts rp ON rp.id = re.post_id AND rp.owner_id = ${owner} AND rp.competitor_id IS NULL
  WHERE re.account_id = ${account} AND re.type IN ('reply','quote') AND COALESCE(re.occurred_at, rp.created_at) > ${since})`;

/** SQL: true when the owner removed this account. */
export const REMOVED_SQL = (account: string, owner: string) =>
  `EXISTS (SELECT 1 FROM removed_leads rl WHERE rl.account_id = ${account} AND rl.owner_id = ${owner})`;

/** The person follows a competitor this owner tracks (seen by a competitor follower check). */
export const COMP_FOLLOW_SQL = (account: string, owner: string) =>
  `EXISTS (SELECT 1 FROM competitor_follows cf JOIN competitors cc ON cc.id = cf.competitor_id AND cc.owner_id = ${owner} WHERE cf.account_id = ${account})`;
/** When a check first saw them newly follow one of the owner's competitors (people from the first read don't count). */
/** When a scan first found this person on any of the owner's posts (own or competitor). */
const OWN_FOUND_MIN = (account: string, owner: string) =>
  `(SELECT MIN(e0.found_at) FROM engagements e0 JOIN posts p0 ON p0.id = e0.post_id AND p0.owner_id = ${owner} WHERE e0.account_id = ${account})`;
const COMP_FOLLOW_FOUND = (account: string, owner: string, agg: "MIN" | "MAX") =>
  `(SELECT ${agg}(cf.first_seen_at) FROM competitor_follows cf JOIN competitors cc ON cc.id = cf.competitor_id AND cc.owner_id = ${owner} WHERE cf.account_id = ${account} AND cf.baseline = 0)`;

const REL_SQL = RELEVANT.map((r) => `'${r}'`).join(",");
/** A person counts as reviewed once you or the AI gave a verdict; your own call wins over the AI's. */
const VERDICT_JOIN = (biz: string) => `engagements e
   LEFT JOIN reviews r ON r.account_id = e.account_id AND r.business_id = ${biz}
   LEFT JOIN ai_scores s ON s.account_id = e.account_id AND s.business_id = ${biz}`;
const REVIEWED_SQL = `(r.classification IS NOT NULL OR s.account_id IS NOT NULL)`;
const RELEVANT_SQL = `(CASE WHEN r.classification IS NOT NULL THEN r.classification IN (${REL_SQL})
   ELSE COALESCE(s.user_verdict, s.verdict) = 'qualified' END)`;

const POST_SELECT = `SELECT p.*,
   (SELECT COUNT(DISTINCT e.account_id)::int FROM engagements e WHERE e.post_id = p.id) AS accessible,
   (SELECT COUNT(DISTINCT e.account_id)::int FROM ${VERDICT_JOIN("$1")} WHERE e.post_id = p.id AND ${REVIEWED_SQL}) AS reviewed,
   (SELECT COUNT(DISTINCT e.account_id)::int FROM ${VERDICT_JOIN("$1")} WHERE e.post_id = p.id AND ${RELEVANT_SQL} AND NOT ${REMOVED_SQL("e.account_id", "p.owner_id")}) AS relevant,
   (SELECT COUNT(DISTINCT e.account_id)::int FROM engagements e JOIN ai_scores s ON s.account_id = e.account_id AND s.business_id = $1
      WHERE e.post_id = p.id AND COALESCE(s.user_verdict, s.verdict) = 'qualified' AND NOT ${REMOVED_SQL("e.account_id", "p.owner_id")}) AS qualified,
   (SELECT COUNT(DISTINCT e.account_id)::int FROM engagements e JOIN ai_scores s ON s.account_id = e.account_id AND s.business_id = $1
      WHERE e.post_id = p.id AND COALESCE(s.user_verdict, s.verdict) = 'maybe' AND NOT ${REMOVED_SQL("e.account_id", "p.owner_id")}) AS maybe,
   (SELECT COALESCE(SUM(c.est_cost_usd),0)::float8 FROM api_calls c WHERE c.post_id = p.id AND c.mode = p.source) AS cost,
   (SELECT COALESCE(SUM(c.est_cost_usd),0)::float8 FROM api_calls c WHERE c.post_id = p.id AND c.mode = p.source AND c.platform = 'x') AS x_cost,
   comp.username AS comp_username, comp.name AS comp_name, comp.avatar_url AS comp_avatar, comp.company AS comp_company
 FROM posts p LEFT JOIN competitors comp ON comp.id = p.competitor_id`;

export async function listPosts(businessId: number, mode?: DataMode): Promise<PostRow[]> {
  return q<PostRow>(`${POST_SELECT} WHERE p.source = $2 AND p.owner_id = $3 AND p.competitor_id IS NULL ORDER BY p.created_at DESC`, [
    businessId,
    mode ?? (await dataMode()),
    await me(),
  ]);
}

export async function getPost(id: string, businessId: number): Promise<PostRow | null> {
  return (await one<PostRow>(`${POST_SELECT} WHERE p.id = $2 AND p.owner_id = $3`, [businessId, id, await me()])) ?? null;
}

export function previewEngagementImport(post: PostRow, likesReadable: boolean | null = null) {
  return estimateEngagementImport({
    likes: post.likes,
    reposts: post.reposts,
    quotes: post.quotes,
    replies: post.replies,
    createdAt: post.created_at,
    competitor: post.competitor_id ? { likesReadable } : undefined,
  });
}

// ---------- engagement ----------

export async function upsertAccount(t: Queryable, p: PlatformProfile, src: DataMode) {
  // Protected accounts: keep only the id/handle needed for counting; never store their profile content.
  const safe = p.protected ? { ...p, name: null, bio: null, website: null } : p;
  await t.query(
    `INSERT INTO accounts (id, platform, platform_user_id, username, name, bio, website, avatar_url, followers, verified, protected, source, fetched_at)
     VALUES ($1, 'x', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ${SQL_NOW})
     ON CONFLICT(id) DO UPDATE SET username=excluded.username, name=excluded.name, bio=excluded.bio, website=excluded.website,
       avatar_url=excluded.avatar_url, followers=excluded.followers, verified=excluded.verified, protected=excluded.protected,
       fetched_at=excluded.fetched_at`,
    [`x:${safe.platformUserId}`, safe.platformUserId, safe.username, safe.name, safe.bio, safe.website, safe.avatarUrl, safe.followers, safe.verified ? 1 : 0, safe.protected ? 1 : 0, src],
  );
}

/** Stores engaged accounts. Pass `coverage` for a full historical import (marks the post as analysed). */
export async function storeEngagement(
  postId: string,
  engaged: EngagedProfile[],
  src: DataMode,
  via: "historical_lookup" | "activity_event" | "synthetic",
  coverage?: object,
  /** False while a scan is still streaming pages in: the post isn't marked scanned until the scan finishes. */
  markScanned = true,
) {
  await tx(async (t) => {
    for (const e of engaged) {
      await upsertAccount(t, e.profile, src);
      await t.query(
        `INSERT INTO engagements (post_id, account_id, type, source, occurred_at, content, ref_post_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (post_id, account_id, type) DO UPDATE SET content = COALESCE(excluded.content, engagements.content),
           ref_post_id = COALESCE(excluded.ref_post_id, engagements.ref_post_id)`,
        [postId, `x:${e.profile.platformUserId}`, e.type, via, e.occurredAt, e.profile.protected ? null : (e.text ?? null), e.refPostId ?? null],
      );
    }
    if (!markScanned) return;
    if (coverage) {
      await t.query(`UPDATE posts SET engagement_fetched_at = ${SQL_NOW}, coverage = $1 WHERE id = $2`, [JSON.stringify(coverage), postId]);
    } else {
      await t.query(`UPDATE posts SET engagement_fetched_at = COALESCE(engagement_fetched_at, ${SQL_NOW}) WHERE id = $1`, [postId]);
    }
  });
}

/** Progress of a scan: the signal being read, and the people found so far (per signal, and distinct in total). */
export type ImportProgress = (p: { step: EngagementType; counts: Partial<Record<EngagementType, number>>; found: number }) => Promise<void>;

/**
 * Reads everyone who engaged with a post and stores them. Each page is stored as it arrives, so the
 * post's lead list fills in while the scan is still running; `onProgress` reports each step.
 */
export async function importEngagement(postId: string, onProgress?: ImportProgress) {
  const row = await one<PostRow & { author_id: string; owner_id: string | null; scanned_counts: string | null }>(
    "SELECT * FROM posts WHERE id = $1 AND owner_id = $2",
    [postId, await me()],
  );
  if (!row) throw new Error("Unknown post.");
  if (row.source === "live" && !gates.liveEngagement()) {
    throw new Error("Live engagement retrieval is disabled (X_LIVE_ENGAGEMENT=off) until X confirms the use case.");
  }
  const s = row.source === "live" ? new LiveXSource() : new SyntheticXSource();
  const post: PlatformPost = {
    platformPostId: row.platform_post_id,
    authorId: row.author_id,
    text: row.text,
    url: row.url,
    createdAt: row.created_at,
    impressions: row.impressions,
    likes: row.likes,
    replies: row.replies,
    reposts: row.reposts,
    quotes: row.quotes,
  };
  // House accounts aren't leads on a competitor's post: the competitor itself, the other accounts you track, and you.
  let house: Set<string> | null = null;
  if (row.competitor_id) {
    house = new Set(
      (await q<{ platform_user_id: string }>("SELECT platform_user_id FROM competitors WHERE owner_id = $1", [row.owner_id])).map((r) => r.platform_user_id),
    );
    house.add(row.author_id);
    if (row.owner_id) house.add(row.owner_id);
  }
  const keep = (list: EngagedProfile[]) => (house ? list.filter((e) => !house.has(e.profile.platformUserId)) : list);
  // Rescan of a live post: read its current counts first (one post read) and skip every list whose count
  // hasn't grown since the last scan. Those people are already stored, so re-reading them would only re-bill.
  const skip = new Set<EngagementType>();
  let counted: PostCounts | null = null;
  if (row.source === "live") {
    counted = await s.metrics(row.platform_post_id, postId).catch(() => null);
    if (counted) {
      await q("UPDATE posts SET likes = $2, reposts = $3, quotes = $4, replies = $5 WHERE id = $1", [postId, counted.likes, counted.reposts, counted.quotes, counted.replies]);
      Object.assign(post, counted);
      const before = row.engagement_fetched_at && row.scanned_counts ? (JSON.parse(row.scanned_counts) as PostCounts) : null;
      if (before) {
        if (counted.likes <= before.likes) skip.add("like");
        if (counted.reposts <= before.reposts) skip.add("repost");
        if (counted.quotes <= before.quotes) skip.add("quote");
        if (counted.replies <= before.replies) skip.add("reply");
      }
    }
  }
  const via = row.source === "live" ? "historical_lookup" : "synthetic";
  const counts: Partial<Record<EngagementType, number>> = {};
  const people = new Set<string>();
  // Snapshot X's real balance around a live scan so Economics can compare charged vs estimated.
  if (row.source === "live") await snapshotBalance("before scan", { force: true });
  const result = await s.engagement(post, postId, async (step, batch) => {
    const fresh = keep(batch);
    if (fresh.length) await storeEngagement(postId, fresh, row.source, via, undefined, false);
    counts[step] = (counts[step] ?? 0) + fresh.length;
    for (const e of fresh) people.add(e.profile.platformUserId);
    await onProgress?.({ step, counts: { ...counts }, found: people.size });
  }, skip);
  if (row.source === "live") await snapshotBalance("after scan", { force: true });
  // Lists skipped as unchanged keep what the last scan said about them.
  if (skip.size && row.coverage) {
    const prev = JSON.parse(row.coverage) as EngagementFetchResult["coverage"];
    for (const t of skip) if (prev[t]) result.coverage[t] = prev[t];
  }
  // Pages were stored as they came; this marks the post scanned, with its coverage.
  await storeEngagement(postId, [], row.source, via, result.coverage);
  if (counted) await q("UPDATE posts SET scanned_counts = $2 WHERE id = $1", [postId, JSON.stringify(counted)]);
  return keep(result.engaged).length;
}

// ---------- engagement trail ----------

/**
 * Per-person totals across one owner's own posts (competitor posts don't count toward "Repeat"). Likes carry no timestamp on X, so "when" falls back
 * to the date of the post they engaged with.
 * ownerParam / modeParam are SQL placeholders such as "$1".
 */
export const TRAIL_SQL = (ownerParam: string, modeParam?: string) => `
  SELECT e.account_id,
    COUNT(DISTINCT e.post_id)::int AS trail_posts,
    COUNT(*) FILTER (WHERE e.type = 'like')::int AS trail_likes,
    COUNT(*) FILTER (WHERE e.type = 'reply')::int AS trail_replies,
    COUNT(*) FILTER (WHERE e.type = 'repost')::int AS trail_reposts,
    COUNT(*) FILTER (WHERE e.type = 'quote')::int AS trail_quotes,
    MIN(COALESCE(e.occurred_at, tp.created_at)) AS first_seen,
    MAX(COALESCE(e.occurred_at, tp.created_at)) AS last_seen
  FROM engagements e JOIN posts tp ON tp.id = e.post_id AND tp.owner_id = ${ownerParam} AND tp.competitor_id IS NULL${modeParam ? ` AND tp.source = ${modeParam}` : ""}
  GROUP BY e.account_id`;

export interface TrailEvent {
  post_id: string;
  post_text: string;
  post_url: string;
  post_created_at: string;
  post_source: DataMode;
  post_media: string | null;
  type: EngagementType;
  occurred_at: string | null;
  content: string | null;
  ref_post_id: string | null;
  /** Set when the post was a competitor's. */
  comp_username: string | null;
  comp_name: string | null;
  comp_avatar: string | null;
}

export interface Person {
  account_id: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  avatar_url: string | null;
  followers: number | null;
  verified: number;
  protected: number;
  source: DataMode;
  ai_verdict: string | null;
  /** The enrichment record (JSON), when they've been enriched for this business. */
  enrichment: string | null;
  ai_score: number | null;
  ai_role: string | null;
  ai_company: string | null;
  ai_reason: string | null;
  user_verdict: string | null;
  scored_at: string | null;
  trail_posts: number;
  trail_likes: number;
  trail_replies: number;
  trail_reposts: number;
  trail_quotes: number;
  first_seen: string | null;
  last_seen: string | null;
  /** Set when the signed-in user removed this lead. */
  removed_at: string | null;
  followed_at: string | null;
  follow_baseline: number | null;
  /** Every engagement on the signed-in user's posts, newest first. */
  events: TrailEvent[];
  /** Competitors they were seen following, newest first. */
  competitorFollows: CompetitorFollow[];
}

/** One person's engagement trail with the signed-in user. Null if they never engaged with this user's posts. */
export async function getPerson(accountId: string, businessId: number): Promise<Person | null> {
  const owner = await me();
  const events = await q<TrailEvent>(
    `SELECT e.post_id, p.text AS post_text, p.url AS post_url, p.created_at AS post_created_at, p.source AS post_source, p.media AS post_media,
       e.type, e.occurred_at, e.content, e.ref_post_id, c.username AS comp_username, c.name AS comp_name, c.avatar_url AS comp_avatar
     FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $2
     LEFT JOIN competitors c ON c.id = p.competitor_id
     WHERE e.account_id = $1
     ORDER BY COALESCE(e.occurred_at, p.created_at) DESC, p.created_at DESC,
       CASE e.type WHEN 'reply' THEN 0 WHEN 'quote' THEN 1 WHEN 'repost' THEN 2 ELSE 3 END`,
    [accountId, owner],
  );
  const row = await one<Omit<Person, "events" | "competitorFollows">>(
    `WITH trail AS (${TRAIL_SQL("$3")})
     SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.avatar_url, a.followers, a.verified, a.protected, a.source,
       s.verdict AS ai_verdict, s.score AS ai_score, s.role AS ai_role, s.company AS ai_company, s.reason AS ai_reason, s.user_verdict, s.scored_at,
       COALESCE(t.trail_posts, 0) AS trail_posts, COALESCE(t.trail_likes, 0) AS trail_likes, COALESCE(t.trail_replies, 0) AS trail_replies,
       COALESCE(t.trail_reposts, 0) AS trail_reposts, COALESCE(t.trail_quotes, 0) AS trail_quotes, t.first_seen, t.last_seen,
       (SELECT rl.removed_at FROM removed_leads rl WHERE rl.account_id = a.id AND rl.owner_id = $3) AS removed_at,
       f.first_seen_at AS followed_at, f.baseline AS follow_baseline,
       (SELECT en.data FROM enrichments en WHERE en.account_id = a.id AND en.business_id = $2) AS enrichment
     FROM accounts a LEFT JOIN trail t ON t.account_id = a.id
     LEFT JOIN follows f ON f.account_id = a.id AND f.owner_id = $3
     LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
     WHERE a.id = $1 AND (t.account_id IS NOT NULL OR f.account_id IS NOT NULL OR ${COMP_FOLLOW_SQL("a.id", "$3")}
       OR EXISTS (SELECT 1 FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $3 WHERE e.account_id = a.id))`,
    [accountId, businessId, owner],
  );
  if (!row) return null;
  const competitorFollows = await q<CompetitorFollow>(
    `SELECT c.username, c.name, c.avatar_url, cf.first_seen_at, cf.baseline
     FROM competitor_follows cf JOIN competitors c ON c.id = cf.competitor_id AND c.owner_id = $2
     WHERE cf.account_id = $1 ORDER BY cf.first_seen_at DESC`,
    [accountId, owner],
  );
  return { ...row, events, competitorFollows };
}

/** A competitor the person was seen following. baseline = 1: already following when tracking started. */
export interface CompetitorFollow {
  username: string;
  name: string | null;
  avatar_url: string | null;
  first_seen_at: string;
  baseline: number;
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
  ai_verdict: string | null;
  ai_score: number | null;
  ai_role: string | null;
  ai_company: string | null;
  ai_reason: string | null;
  user_verdict: string | null;
  wrote: string | null;
  /** Each reply / quote they wrote, with the id of that post so the UI can link to it. */
  writes: Write[] | null;
  /** Latest enrichment result (JSON text of src/lib/enrichment.ts Enrichment), if any. */
  enrichment: string | null;
  /** Engagement trail across all of the signed-in user's posts (not just the one being viewed). */
  trail_posts: number;
  trail_likes: number;
  trail_replies: number;
  trail_reposts: number;
  trail_quotes: number;
  first_seen: string | null;
  last_seen: string | null;
  /** When the app first found this person anywhere (any of your posts, a follow, a competitor follow). */
  found_at: string | null;
  /** When the app last found a new engagement from them (a later post, or a reply after a like). */
  last_found_at: string | null;
  /** When you last opened this lead (quick view or person page); clears New for anything found before it. */
  viewed_at?: string | null;
  /** Set when the person removed this lead. */
  removed_at: string | null;
  /** A removed lead who replied or quoted again after being removed. */
  reengaged: number;
  /** Competitor handles whose posts they engaged with (comma list), null if only your own posts. */
  via: string | null;
  /** When a follower check first saw them follow you; null if they don't (or haven't been seen to). */
  followed_at: string | null;
  /** 1 when they already followed you before tracking started, so the date is when tracking began. */
  follow_baseline: number | null;
}

export interface Write {
  type: string;
  text: string;
  /** Reply or quote post id (null for engagement imported before ids were stored). */
  id: string | null;
  /** The post they engaged with, e.g. "x:123". */
  post: string;
}

/**
 * Leads who engaged with the signed-in user's posts. Removed leads are hidden unless `removed: "only"`
 * (the Removed view) or `removed: "include"`.
 */
export async function audience(opts: {
  businessId: number;
  postId?: string;
  mode?: DataMode;
  removed?: "hide" | "only" | "include";
  followersOnly?: boolean;
}): Promise<AudienceRow[]> {
  const mode = opts.mode ?? (await dataMode());
  const params: unknown[] = [env.profileMaxAgeDays(), opts.businessId, mode, await me()];
  // Everyone who engaged with your posts or follows you. A follow shows up as the "follow" signal.
  // Also everyone seen following a competitor you track: they show "via @handle" like competitor post engagers.
  let where = `a.source = $3 AND (e.account_id IS NOT NULL OR f.account_id IS NOT NULL OR ${COMP_FOLLOW_SQL("a.id", "$4")})`;
  if (opts.followersOnly) where += " AND f.account_id IS NOT NULL";
  const removed = opts.removed ?? "hide";
  if (removed === "hide") where += " AND rl.account_id IS NULL";
  if (removed === "only") where += " AND rl.account_id IS NOT NULL";
  if (opts.postId) {
    params.push(opts.postId);
    where += " AND e.post_id = $5";
  }
  return q<AudienceRow>(
    `WITH trail AS (${TRAIL_SQL("$4", "$3")})
     SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.avatar_url, a.followers, a.verified, a.protected, a.fetched_at, a.source,
       concat_ws(',', NULLIF(string_agg(DISTINCT e.type, ','), ''), CASE WHEN f.account_id IS NOT NULL THEN 'follow' END) AS types,
       COALESCE(string_agg(DISTINCT e.post_id, ','), '') AS post_ids,
       f.first_seen_at AS followed_at, f.baseline AS follow_baseline,
       (a.source = 'live' AND now() - a.fetched_at::timestamptz > make_interval(days => $1::int))::int AS stale,
       r.classification, r.status, r.notes,
       s.verdict AS ai_verdict, s.score AS ai_score, s.role AS ai_role, s.company AS ai_company, s.reason AS ai_reason, s.user_verdict,
       string_agg(DISTINCT e.content, E'\\n---\\n') AS wrote,
       jsonb_agg(DISTINCT jsonb_build_object('type', e.type, 'text', e.content, 'id', e.ref_post_id, 'post', e.post_id))
         FILTER (WHERE e.content IS NOT NULL) AS writes,
       en.data AS enrichment,
       NULLIF(array_to_string(ARRAY(SELECT DISTINCT x FROM unnest(array_agg(comp.username) || ARRAY(
         SELECT c2.username FROM competitor_follows cf2 JOIN competitors c2 ON c2.id = cf2.competitor_id AND c2.owner_id = $4 WHERE cf2.account_id = a.id
       )) x WHERE x IS NOT NULL ORDER BY x), ','), '') AS via,
       COALESCE(t.trail_posts, 0) AS trail_posts, COALESCE(t.trail_likes, 0) AS trail_likes, COALESCE(t.trail_replies, 0) AS trail_replies,
       COALESCE(t.trail_reposts, 0) AS trail_reposts, COALESCE(t.trail_quotes, 0) AS trail_quotes, t.first_seen, t.last_seen,
       -- A new follower (not one from the first follower check) counts as found when the check saw them.
       -- found_at: when a scan (own post or competitor post) first found them, per engagement.
       -- So does a new follower of a competitor you track.
       -- found_at is across ALL your sources (not just this post), and a follower from the first check counts as known from then:
       -- someone already known who turns up again is "engaged again", never New.
       LEAST(${OWN_FOUND_MIN("a.id", "$4")}, f.first_seen_at, ${COMP_FOLLOW_FOUND("a.id", "$4", "MIN")}) AS found_at,
       GREATEST(MAX(e.found_at), CASE WHEN f.baseline = 0 THEN f.first_seen_at END, ${COMP_FOLLOW_FOUND("a.id", "$4", "MAX")}) AS last_found_at,
       (SELECT COUNT(*)::int FROM outcomes o WHERE o.account_id = a.id AND o.business_id = $2 AND o.kind = 'conversation') AS conversations,
       (SELECT COUNT(*)::int FROM outcomes o WHERE o.account_id = a.id AND o.business_id = $2 AND o.kind = 'opportunity') AS opportunities,
       rl.removed_at, (rl.account_id IS NOT NULL AND ${REENGAGED_SQL("a.id", "$4", "rl.removed_at")})::int AS reengaged,
       lv.seen_at AS viewed_at
     FROM accounts a
     LEFT JOIN (engagements e JOIN posts mine ON mine.id = e.post_id AND mine.owner_id = $4) ON e.account_id = a.id
     LEFT JOIN follows f ON f.account_id = a.id AND f.owner_id = $4
     LEFT JOIN competitors comp ON comp.id = mine.competitor_id
     LEFT JOIN reviews r ON r.account_id = a.id AND r.business_id = $2
     LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
     LEFT JOIN enrichments en ON en.account_id = a.id AND en.business_id = $2
     LEFT JOIN trail t ON t.account_id = a.id
     LEFT JOIN removed_leads rl ON rl.account_id = a.id AND rl.owner_id = $4
     LEFT JOIN lead_views lv ON lv.account_id = a.id AND lv.owner_id = $4
     WHERE ${where}
     GROUP BY a.id, f.account_id, f.first_seen_at, f.baseline, r.classification, r.status, r.notes, s.verdict, s.score, s.role, s.company, s.reason, s.user_verdict, en.data,
       t.trail_posts, t.trail_likes, t.trail_replies, t.trail_reposts, t.trail_quotes, t.first_seen, t.last_seen, rl.account_id, rl.removed_at, lv.seen_at
     ORDER BY COALESCE(s.score, -1) DESC, a.followers DESC NULLS LAST`,
    params,
  );
}

// ---------- removed leads ----------

/**
 * Removes leads for the signed-in user: they leave every list, stay out of rescans and auto-monitor,
 * and aren't sent to AI scoring again. Nothing is deleted, so Restore brings them back as they were.
 * Only people who engaged with this user's posts, follow them, or follow a competitor they track can be removed. Returns how many were newly removed.
 */
export async function removeLeads(accountIds: string[]) {
  const ids = [...new Set(accountIds)];
  if (!ids.length) return 0;
  const rows = await q<{ account_id: string }>(
    `INSERT INTO removed_leads (owner_id, account_id)
       SELECT DISTINCT $1, x.account_id FROM (
         SELECT e.account_id FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $1
         UNION
         SELECT cf.account_id FROM competitor_follows cf JOIN competitors c ON c.id = cf.competitor_id AND c.owner_id = $1
         UNION
         SELECT f.account_id FROM follows f WHERE f.owner_id = $1
       ) x WHERE x.account_id = ANY($2::text[])
     ON CONFLICT (owner_id, account_id) DO NOTHING RETURNING account_id`,
    [await me(), ids],
  );
  return rows.length;
}

/** How many of these people are currently removed for the signed-in user. */
export async function removedLeadCount(accountIds: string[]) {
  if (!accountIds.length) return 0;
  const [r] = await q<{ n: number }>("SELECT COUNT(*)::int AS n FROM removed_leads WHERE owner_id = $1 AND account_id = ANY($2::text[])", [await me(), accountIds]);
  return r?.n ?? 0;
}

export async function restoreLeads(accountIds: string[]) {
  if (!accountIds.length) return 0;
  const rows = await q<{ account_id: string }>("DELETE FROM removed_leads WHERE owner_id = $1 AND account_id = ANY($2::text[]) RETURNING account_id", [
    await me(),
    accountIds,
  ]);
  return rows.length;
}

/** How many leads are removed, and how many of those replied or quoted again since (0 when the setting is off). */
export async function removedSummary(mode?: DataMode) {
  const owner = await me();
  const m = mode ?? (await dataMode());
  const r = await one<{ removed: number; reengaged: number; resurface: number }>(
    `SELECT COUNT(*)::int AS removed,
       COUNT(*) FILTER (WHERE ${REENGAGED_SQL("rl.account_id", "$1", "rl.removed_at")})::int AS reengaged,
       COALESCE((SELECT resurface_removed FROM users WHERE id = $1), 1)::int AS resurface
     FROM removed_leads rl JOIN accounts a ON a.id = rl.account_id AND a.source = $2
     WHERE rl.owner_id = $1`,
    [owner, m],
  );
  const resurface = Boolean(r?.resurface ?? 1);
  return { removed: r?.removed ?? 0, reengaged: resurface ? (r?.reengaged ?? 0) : 0, resurface };
}

export async function setResurfaceRemoved(on: boolean) {
  await q("UPDATE users SET resurface_removed = $1 WHERE id = $2", [on ? 1 : 0, await me()]);
}

export async function setReview(accountId: string, businessId: number, patch: { classification?: string | null; status?: string; notes?: string }) {
  const cur = await one<{ classification: string | null; status: string; notes: string | null }>(
    "SELECT classification, status, notes FROM reviews WHERE account_id = $1 AND business_id = $2",
    [accountId, businessId],
  );
  const classification = patch.classification !== undefined ? patch.classification : (cur?.classification ?? null);
  let status = patch.status ?? cur?.status ?? "unreviewed";
  if (patch.classification && status === "unreviewed") status = "reviewed";
  const notes = patch.notes !== undefined ? patch.notes : (cur?.notes ?? null);
  await q(
    `INSERT INTO reviews (account_id, business_id, classification, status, notes, updated_at) VALUES ($1,$2,$3,$4,$5,${SQL_NOW})
     ON CONFLICT(account_id, business_id) DO UPDATE SET classification=excluded.classification, status=excluded.status, notes=excluded.notes, updated_at=excluded.updated_at`,
    [accountId, businessId, classification, status, notes],
  );
}

export async function addOutcome(accountId: string, businessId: number, kind: "conversation" | "opportunity", note?: string) {
  await q("INSERT INTO outcomes (account_id, business_id, kind, note) VALUES ($1,$2,$3,$4)", [accountId, businessId, kind, note ?? null]);
}

export async function removeOutcome(accountId: string, businessId: number, kind: "conversation" | "opportunity") {
  await q("DELETE FROM outcomes WHERE id = (SELECT id FROM outcomes WHERE account_id=$1 AND business_id=$2 AND kind=$3 ORDER BY id DESC LIMIT 1)", [accountId, businessId, kind]);
}

// ---------- new leads ----------

/** Before the first "Mark all seen", "since last check" means the last day. */
const FIRST_CHECK_MS = 24 * 3600 * 1000;

/** When the signed-in user last marked their leads as seen (or a day ago, if never). */
export async function leadsSeenAt(): Promise<string> {
  const row = await one<{ leads_seen_at: string | null }>("SELECT leads_seen_at FROM users WHERE id = $1", [await me()]);
  return row?.leads_seen_at ?? isoSeconds(Date.now() - FIRST_CHECK_MS);
}

/** What the lead list needs for its New view: your last check, and "now" as the server saw it. */
export async function freshConfig(): Promise<{ since: string; now: string }> {
  return { since: await leadsSeenAt(), now: isoSeconds(Date.now()) };
}

/** Same text format as SQL_NOW ("2026-12-04T09:00:00Z"), so timestamps compare as plain strings. */
export const isoSeconds = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");

/** Marks everything found up to `at` (default now) as seen. Never moves the mark backwards or into the future. */
export async function markLeadsSeen(at?: string) {
  const now = Date.now();
  const t = at && Number.isFinite(Date.parse(at)) ? Math.min(Date.parse(at), now) : now;
  await q("UPDATE users SET leads_seen_at = GREATEST(COALESCE(leads_seen_at, ''), $2) WHERE id = $1", [await me(), isoSeconds(t)]);
}

/** Opening a lead clears its New badge: anything found before now stops counting as new for that person. */
export async function markLeadViewed(accountId: string) {
  await q(
    `INSERT INTO lead_views (owner_id, account_id) SELECT $1, id FROM accounts WHERE id = $2
     ON CONFLICT (owner_id, account_id) DO UPDATE SET seen_at = EXCLUDED.seen_at`,
    [await me(), accountId],
  );
}

/**
 * People the app found for the first time after `since`: new engagers, new followers, new competitor followers.
 * Someone already known (an earlier post, a follower from the first check) who turns up again isn't counted.
 * Pass businessId to leave out anyone marked Not a fit for that business, matching the list's default view.
 */
export async function newLeadCount(since: string, mode?: DataMode, businessId?: number): Promise<number> {
  const m = mode ?? (await dataMode());
  const row = await one<{ n: number }>(
    `WITH hits AS (
       SELECT e.account_id, e.found_at AS t, true AS real FROM engagements e
       JOIN posts p ON p.id = e.post_id AND p.owner_id = $1 AND p.source = $2
       UNION ALL
       SELECT f.account_id, f.first_seen_at, f.baseline = 0 FROM follows f JOIN accounts a ON a.id = f.account_id AND a.source = $2
       WHERE f.owner_id = $1
       UNION ALL
       SELECT cf.account_id, cf.first_seen_at, true FROM competitor_follows cf JOIN competitors c ON c.id = cf.competitor_id AND c.owner_id = $1 AND c.source = $2
       WHERE cf.baseline = 0
     ),
     found AS (
       SELECT account_id, MAX(t) AS t FROM hits GROUP BY account_id
       HAVING MIN(t) > $3 AND bool_or(real)
     )
     SELECT COUNT(*)::int AS n FROM found x
     LEFT JOIN lead_views lv ON lv.account_id = x.account_id AND lv.owner_id = $1
     LEFT JOIN ai_scores s ON s.account_id = x.account_id AND s.business_id = $4
     LEFT JOIN removed_leads rl ON rl.account_id = x.account_id AND rl.owner_id = $1
     WHERE rl.account_id IS NULL AND (lv.seen_at IS NULL OR lv.seen_at < x.t) AND ($4::int IS NULL OR COALESCE(s.user_verdict, s.verdict, '') <> 'not')`,
    [await me(), m, since, businessId ?? null],
  );
  return row?.n ?? 0;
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
  xCost: number;
  aiCost: number;
  costPerRelevant: number | null;
  conversations: number;
  opportunities: number;
}

export async function economics(businessId: number, mode?: DataMode) {
  const posts = await listPosts(businessId, mode ?? (await dataMode()));
  const outcomesFor = async (postIds: string[], kind: string) =>
    postIds.length
      ? (await one<{ n: number }>(
          // Attribute an outcome to a post when the account engaged with that post.
          `SELECT COUNT(DISTINCT o.id)::int AS n FROM outcomes o WHERE o.business_id = $1 AND o.kind = $2
             AND o.account_id IN (SELECT account_id FROM engagements WHERE post_id = ANY($3::text[]))`,
          [businessId, kind, postIds],
        ))!.n
      : 0;
  const relevantDistinct = async (postIds: string[]) =>
    postIds.length
      ? (await one<{ n: number }>(
          `SELECT COUNT(DISTINCT e.account_id)::int AS n FROM ${VERDICT_JOIN("$1")}
           WHERE e.post_id = ANY($2::text[]) AND ${RELEVANT_SQL}`,
          [businessId, postIds],
        ))!.n
      : 0;
  const group = async (key: string, label: string, ps: PostRow[]): Promise<EconRow> => {
    const ids = ps.map((p) => p.id);
    const impressions = ps.reduce((s, p) => s + (p.impressions ?? 0), 0);
    const relevant = await relevantDistinct(ids);
    const cost = ps.reduce((s, p) => s + p.cost, 0);
    const xCost = ps.reduce((s, p) => s + p.x_cost, 0);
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
      xCost,
      aiCost: cost - xCost,
      costPerRelevant: relevant ? cost / relevant : null,
      conversations: await outcomesFor(ids, "conversation"),
      opportunities: await outcomesFor(ids, "opportunity"),
    };
  };
  // Only posts whose engagement has been retrieved count toward the comparison.
  const analysed = posts.filter((p) => p.engagement_fetched_at);
  return {
    total: await group("total", "All analysed posts", analysed),
    byPost: await Promise.all(analysed.map((p) => group(p.id, p.text, [p]))),
  };
}

export async function costLedger(mode: DataMode, limit = 50) {
  return q<{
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
    platform: string;
    media_reads: number;
    dup_resources: number;
  }>("SELECT * FROM api_calls WHERE mode = $1 AND owner_id = $3 ORDER BY id DESC LIMIT $2", [mode, limit, await me()]);
}

// ---------- compliance ----------

/** Removes one account everywhere (e.g. X reports it deleted/suspended, or the person asks). */
export async function deleteAccount(platformUserId: string) {
  await q("DELETE FROM accounts WHERE id = $1", [`x:${platformUserId}`]);
}

export async function deletePostAndEngagement(platformPostId: string) {
  await tx(async (t) => {
    await t.query("DELETE FROM posts WHERE id = $1", [`x:${platformPostId}`]);
    await t.query("DELETE FROM accounts WHERE id NOT IN (SELECT DISTINCT account_id FROM engagements) AND id NOT IN (SELECT account_id FROM follows)");
  });
}

/** Purge the signed-in user's X content for a mode (used on disconnect / access termination). */
export async function purgeXData(mode: DataMode, ownerId?: string) {
  const owner = ownerId ?? (await me());
  await tx(async (t) => {
    await t.query("DELETE FROM posts WHERE source = $1 AND owner_id = $2", [mode, owner]);
    await t.query("DELETE FROM competitors WHERE source = $1 AND owner_id = $2", [mode, owner]);
    // Profiles are shared between users: drop only those nobody's posts reference any more.
    await t.query("DELETE FROM follows WHERE owner_id = $1 AND account_id IN (SELECT id FROM accounts WHERE source = $2)", [owner, mode]);
    if (mode === "live") await t.query("DELETE FROM follower_sync WHERE owner_id = $1", [owner]);
    // Profiles are shared between users: drop only those nobody's posts or follows reference any more.
    await t.query(
      "DELETE FROM accounts WHERE source = $1 AND id NOT IN (SELECT DISTINCT account_id FROM engagements) AND id NOT IN (SELECT account_id FROM follows)",
      [mode],
    );
  });
}

export async function resetSynthetic() {
  await purgeXData("synthetic");
  await q("DELETE FROM api_calls WHERE mode = 'synthetic' AND owner_id = $1", [await me()]);
}

/** Throws unless the post belongs to the signed-in user. */
export async function assertOwnPost(postId: string) {
  if (!(await one("SELECT id FROM posts WHERE id = $1 AND owner_id = $2", [postId, await me()]))) throw new Error("Unknown post.");
}

// ---------- competitors ----------

export const competitorPostId = (ownerId: string, platformPostId: string) => `cx:${ownerId}:${platformPostId}`;
/** Someone else's post that a user checked by URL: each user gets their own copy (x:<id> is the author's). */
export const checkedPostId = (ownerId: string, platformPostId: string) => `xu:${ownerId}:${platformPostId}`;

/** Posts read per "Load posts" (newest first) and per "Load older". */
export const COMPETITOR_PAGE = 10;

export interface Competitor {
  id: number;
  platform_user_id: string;
  username: string;
  name: string | null;
  bio: string | null;
  avatar_url: string | null;
  followers: number | null;
  company: string | null;
  source: DataMode;
  added_at: string;
  posts_synced_at: string | null;
  posts: number;
  scanned: number;
  people: number;
  qualified: number;
  /** People seen newly following this account since follower tracking started. */
  new_followers: number;
  fw_started_at: string | null;
}

export async function listCompetitors(businessId: number, mode?: DataMode): Promise<Competitor[]> {
  return q<Competitor>(
    `SELECT c.*,
       (SELECT COUNT(*)::int FROM posts p WHERE p.competitor_id = c.id) AS posts,
       (SELECT COUNT(*)::int FROM posts p WHERE p.competitor_id = c.id AND p.engagement_fetched_at IS NOT NULL) AS scanned,
       (SELECT COUNT(DISTINCT e.account_id)::int FROM engagements e JOIN posts p ON p.id = e.post_id WHERE p.competitor_id = c.id) AS people,
       (SELECT COUNT(DISTINCT x.account_id)::int FROM (
          SELECT e.account_id FROM engagements e JOIN posts p ON p.id = e.post_id WHERE p.competitor_id = c.id
          UNION SELECT cf.account_id FROM competitor_follows cf WHERE cf.competitor_id = c.id
        ) x JOIN ai_scores s ON s.account_id = x.account_id AND s.business_id = $1
          WHERE COALESCE(s.user_verdict, s.verdict) = 'qualified') AS qualified,
       (SELECT COUNT(*)::int FROM competitor_follows cf WHERE cf.competitor_id = c.id AND cf.baseline = 0) AS new_followers
     FROM competitors c WHERE c.owner_id = $2 AND c.source = $3
     ORDER BY LOWER(COALESCE(c.company, c.username)), c.added_at`,
    [businessId, await me(), mode ?? (await dataMode())],
  );
}

export async function listCompetitorPosts(businessId: number, opts: { competitorId?: number; mode?: DataMode } = {}): Promise<PostRow[]> {
  const params: unknown[] = [businessId, opts.mode ?? (await dataMode()), await me()];
  let where = "p.source = $2 AND p.owner_id = $3 AND p.competitor_id IS NOT NULL";
  if (opts.competitorId) {
    params.push(opts.competitorId);
    where += " AND p.competitor_id = $4";
  }
  const select = POST_SELECT.replace(
    "SELECT p.*,",
    "SELECT p.*, (p.first_seen_at IS NOT NULL AND comp.posts_prev_synced_at IS NOT NULL AND p.first_seen_at > comp.posts_prev_synced_at)::int AS fresh,",
  );
  return q<PostRow>(`${select} WHERE ${where} ORDER BY p.created_at DESC`, params);
}

/** Refreshes every tracked competitor's newest posts (in the current data mode). Returns how many posts are new. */
export async function refreshCompetitorPosts() {
  const owner = await me();
  const mode = await dataMode();
  const list = await q<{ id: number }>("SELECT id FROM competitors WHERE owner_id = $1 AND source = $2 ORDER BY id", [owner, mode]);
  let fresh = 0;
  for (const c of list) fresh += await syncCompetitorPosts(c.id);
  return { accounts: list.length, fresh };
}

/**
 * Hourly cron: users with daily competitor post refresh on get every tracked account's newest posts,
 * once a day. Budget or connection errors turn it off instead of failing every day.
 */
export async function runDueCompetitorPostRefreshes(now = new Date(), limit = 20) {
  const due = await q<{ id: string }>(
    "SELECT id FROM users WHERE comp_posts_daily = 1 AND (comp_posts_next_at IS NULL OR comp_posts_next_at <= $1) ORDER BY comp_posts_next_at LIMIT $2",
    [now.toISOString(), limit],
  );
  const results: { user: string; ok: boolean; note: string }[] = [];
  for (const u of due) {
    let keepOn = true;
    let note: string;
    let ok = true;
    // Claim it first, so an overlapping cron run doesn't refresh twice.
    await q("UPDATE users SET comp_posts_next_at = $2 WHERE id = $1", [u.id, new Date(now.getTime() + 86_400_000).toISOString()]);
    try {
      const r = await runAsUser(u.id, () => refreshCompetitorPosts());
      note = `${r.fresh} new from ${r.accounts} accounts.`;
    } catch (err) {
      ok = false;
      note = err instanceof Error ? err.message : String(err);
      if (/budget|spending limit|not connected|disabled|data mode/i.test(note)) keepOn = false;
    }
    if (!keepOn) await q("UPDATE users SET comp_posts_daily = 0, comp_posts_next_at = NULL WHERE id = $1", [u.id]);
    results.push({ user: u.id, ok, note });
  }
  return results;
}

export async function competitorPostsSchedule() {
  const r = await one<{ daily: number; next_at: string | null }>("SELECT comp_posts_daily AS daily, comp_posts_next_at AS next_at FROM users WHERE id = $1", [await me()]);
  return { daily: Boolean(r?.daily), nextAt: r?.next_at ?? null };
}

export async function setCompetitorPostsDaily(on: boolean, now = new Date()) {
  await q("UPDATE users SET comp_posts_daily = $2, comp_posts_next_at = $3 WHERE id = $1", [
    await me(),
    on ? 1 : 0,
    on ? new Date(now.getTime() + 86_400_000).toISOString() : null,
  ]);
}

const cleanHandle = (v: string) =>
  v.trim().replace(/^@/, "").replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0];

export interface AccountHit {
  username: string;
  name: string | null;
  avatar_url: string | null;
  followers: number | null;
  verified: boolean;
  /** Where the app already knows it from; "x" when it came from X's user search. */
  from: "suggested" | "lead" | "follower" | "x";
  tracked: boolean;
  protected: boolean;
}

/** What X's user search accepts: letters, digits, underscores, apostrophes and spaces, 1-50 chars. */
export function accountQuery(input: string) {
  const v = input.trim();
  const handle = /^(@|https?:\/\/|(www\.)?(x|twitter)\.com\/)/i.test(v) ? cleanHandle(v) : v;
  return handle.replace(/[^A-Za-z0-9_' ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 50);
}

export const ACCOUNT_SEARCH_MAX = 5;

/**
 * Typeahead for adding a competitor. Accounts the app already holds (AI suggestions, your leads, your followers)
 * match for free; with `x`, X's user search adds up to ACCOUNT_SEARCH_MAX more ($0.01 each, repeats today free).
 */
export async function searchAccounts(input: string, opts: { x: boolean }): Promise<{ known: AccountHit[]; x: AccountHit[] | null; xError?: string }> {
  const query = accountQuery(input);
  if (query.length < 2) return { known: [], x: null };
  const owner = await requireUser();
  const mode = await dataMode();
  const like = `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const rows = await q<Omit<AccountHit, "tracked" | "verified" | "protected"> & { verified: number; protected: number; rank: number }>(
    `SELECT DISTINCT ON (LOWER(username)) username, name, avatar_url, followers, verified, protected, "from", rank FROM (
       SELECT s.username, s.name, s.avatar_url, s.followers, s.verified, 0 AS protected, 'suggested' AS "from", 0 AS rank
         FROM competitor_suggestions s WHERE s.owner_id = $1 AND s.source = $2 AND s.dismissed = 0 AND (s.username ILIKE $3 OR s.name ILIKE $3 OR s.company ILIKE $3)
       UNION ALL
       SELECT a.username, a.name, a.avatar_url, a.followers, a.verified, a.protected, 'lead', 1
         FROM accounts a WHERE a.source = $2 AND (a.username ILIKE $3 OR a.name ILIKE $3)
          AND EXISTS (SELECT 1 FROM engagements e JOIN posts p ON p.id = e.post_id WHERE e.account_id = a.id AND p.owner_id = $1)
       UNION ALL
       SELECT a.username, a.name, a.avatar_url, a.followers, a.verified, a.protected, 'follower', 2
         FROM follows f JOIN accounts a ON a.id = f.account_id WHERE f.owner_id = $1 AND a.source = $2 AND (a.username ILIKE $3 OR a.name ILIKE $3)
     ) k ORDER BY LOWER(username), rank`,
    [owner.id, mode, like],
  );
  const tracked = new Set(
    (await q<{ u: string }>("SELECT LOWER(username) AS u FROM competitors WHERE owner_id = $1 AND source = $2", [owner.id, mode])).map((r) => r.u),
  );
  const mine = owner.username.toLowerCase();
  const stem = query.toLowerCase().replace(/ /g, "");
  const pre = { test: (u: string) => u.toLowerCase().startsWith(stem) };
  const known = rows
    .filter((r) => r.username.toLowerCase() !== mine)
    .map((r) => ({ ...r, verified: Boolean(r.verified), protected: Boolean(r.protected), tracked: tracked.has(r.username.toLowerCase()) }))
    // Handle-prefix matches first, then the bigger account.
    .sort((a, b) => Number(pre.test(b.username)) - Number(pre.test(a.username)) || (b.followers ?? 0) - (a.followers ?? 0))
    .slice(0, 6)
    .map(({ username, name, avatar_url, followers, verified, from, tracked, protected: p }) => ({ username, name, avatar_url, followers, verified, from, tracked, protected: p }));

  if (!opts.x) return { known, x: null };
  try {
    const s = await source();
    const found = await s.searchUsers(query, ACCOUNT_SEARCH_MAX);
    const seen = new Set(known.map((k) => k.username.toLowerCase()));
    const x = found
      .filter((u) => u.username.toLowerCase() !== mine && !seen.has(u.username.toLowerCase()))
      .map((u) => ({
        username: u.username,
        name: u.name,
        avatar_url: u.avatarUrl,
        followers: u.followers,
        verified: u.verified,
        from: "x" as const,
        tracked: tracked.has(u.username.toLowerCase()),
        protected: u.protected,
      }));
    return { known, x };
  } catch (e) {
    console.error("account search", e);
    const msg = e instanceof Error ? e.message : "";
    const xError = /limit|credit|budget/i.test(msg) && !/rate/i.test(msg) ? "X search is paused: your spend limit is reached." : /429|Rate limited/i.test(msg) ? "X search is busy. Try again in a minute." : /disabled|Connect your X/i.test(msg) ? "X search is off in this mode." : "X search didn't answer. Press Enter to look up the handle.";
    return { known, x: [], xError };
  }
}

/** Looks the account up on X (one user read), saves it, then loads its newest posts. */
export async function addCompetitor(input: string, company: string | null) {
  const handle = cleanHandle(input);
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) throw new Error("That doesn't look like an X handle.");
  const owner = await requireUser();
  if (owner.username.toLowerCase() === handle.toLowerCase()) throw new Error("That's your own account. Your posts are on the Posts page.");
  const mode = await dataMode();
  const existing = await one<{ id: number }>("SELECT id FROM competitors WHERE owner_id = $1 AND LOWER(username) = LOWER($2) AND source = $3", [owner.id, handle, mode]);
  if (existing) throw new Error(`You already track @${handle}.`);
  const s = await source();
  const u = await s.userByUsername(handle);
  if (!u) throw new Error(`@${handle} wasn't found on X.`);
  if (u.protected) throw new Error(`@${u.username} is protected, so X doesn't share their posts or engagement.`);
  company = company?.trim() || (await guessCompany(owner.id, mode, u));
  const row = await one<{ id: number }>(
    `INSERT INTO competitors (owner_id, platform_user_id, username, name, bio, avatar_url, followers, company, source)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     ON CONFLICT (owner_id, platform_user_id, source) DO UPDATE SET username = excluded.username, company = COALESCE(excluded.company, competitors.company)
     RETURNING id`,
    [owner.id, u.platformUserId, u.username, u.name, u.bio, u.avatarUrl, u.followers, company?.trim() || null, mode],
  );
  await adoptFounders(owner.id, mode, u.username, company ?? u.name ?? u.username, row!.id);
  const n = await syncCompetitorPosts(row!.id);
  return { id: row!.id, username: u.username, posts: n };
}

/**
 * The company an account belongs to, so brands and founders group without typing it: the AI suggestion's
 * company if it came from one, else the company of a tracked account it tags in its bio ("CEO @eightsleep").
 * Null when neither applies: the group then shows the account's own name.
 */
async function guessCompany(owner: string, mode: DataMode, u: PlatformProfile): Promise<string | null> {
  const sug = await one<{ company: string }>(
    "SELECT company FROM competitor_suggestions WHERE owner_id = $1 AND source = $2 AND LOWER(username) = LOWER($3) ORDER BY id DESC LIMIT 1",
    [owner, mode, u.username],
  );
  if (sug?.company) return sug.company;
  const tags = bioHandles({ bio: u.bio, username: u.username }, 5).map((h) => h.toLowerCase());
  if (!tags.length) return null;
  const brand = await one<{ company: string | null; name: string | null; username: string }>(
    "SELECT company, name, username FROM competitors WHERE owner_id = $1 AND source = $2 AND LOWER(username) = ANY($3::text[]) ORDER BY id LIMIT 1",
    [owner, mode, tags],
  );
  return brand ? brand.company?.trim() || brand.name || brand.username : null;
}

/** A brand added after its founders: founders without a company of their own who tag it in their bio join its group. */
async function adoptFounders(owner: string, mode: DataMode, handle: string, company: string, brandId: number) {
  const loose = await q<{ id: number; username: string; bio: string | null }>(
    "SELECT id, username, bio FROM competitors WHERE owner_id = $1 AND source = $2 AND id <> $3 AND (company IS NULL OR company = '') AND bio ILIKE $4",
    [owner, mode, brandId, `%@${handle}%`],
  );
  for (const c of loose) {
    if (bioHandles(c, 5).some((h) => h.toLowerCase() === handle.toLowerCase())) await q("UPDATE competitors SET company = $1 WHERE id = $2", [company, c.id]);
  }
}

/** Renames a group (or merges it into another by giving that one's name): sets the company on each account in it. */
export async function renameCompetitorGroup(ids: number[], company: string) {
  const name = company.trim().slice(0, 120);
  if (!name) throw new Error("Give the group a name.");
  await q("UPDATE competitors SET company = $1 WHERE owner_id = $2 AND id = ANY($3::int[])", [name, await me(), ids.filter(Number.isInteger)]);
}

/** Reads the competitor's newest original posts, or (older) the page before the oldest one already loaded. */
export async function syncCompetitorPosts(competitorId: number, opts: { older?: boolean; limit?: number } = {}) {
  const owner = await me();
  const c = await one<{ id: number; platform_user_id: string; username: string; source: DataMode }>(
    "SELECT id, platform_user_id, username, source FROM competitors WHERE id = $1 AND owner_id = $2",
    [competitorId, owner],
  );
  if (!c) throw new Error("Unknown competitor.");
  const s = await source();
  if (s.mode !== c.source) throw new Error("Switch back to the data mode you added this competitor in.");
  let until: Date | undefined;
  if (opts.older) {
    const oldest = await one<{ created_at: string | null }>("SELECT MIN(created_at) AS created_at FROM posts WHERE competitor_id = $1", [c.id]);
    if (oldest?.created_at) until = new Date(oldest.created_at);
  }
  const posts = await s.userPosts({ platformUserId: c.platform_user_id, username: c.username }, opts.limit ?? COMPETITOR_PAGE, until);
  let fresh = 0;
  await tx(async (t) => {
    const known = new Set(
      (await t.query<{ id: string }>("SELECT id FROM posts WHERE competitor_id = $1", [c.id])).map((r) => r.id),
    );
    for (const p of posts) {
      const id = competitorPostId(owner, p.platformPostId);
      if (!known.has(id)) fresh++;
      await upsertPost(t, p, s.mode, owner, null, c.id);
      // Older pages aren't news: only posts found by a refresh of the newest get the New marker.
      if (opts.older && !known.has(id)) await t.query("UPDATE posts SET first_seen_at = NULL WHERE id = $1", [id]);
    }
    if (!opts.older) await t.query(`UPDATE competitors SET posts_prev_synced_at = posts_synced_at, posts_synced_at = ${SQL_NOW} WHERE id = $1`, [c.id]);
  });
  return opts.older ? posts.length : fresh;
}

export async function setCompetitorCompany(competitorId: number, company: string | null) {
  await q("UPDATE competitors SET company = $1 WHERE id = $2 AND owner_id = $3", [company?.trim() || null, competitorId, await me()]);
}

/** Stops tracking: its posts and their engagement go; profiles nobody else references are dropped. */
export async function removeCompetitor(competitorId: number) {
  const owner = await me();
  await tx(async (t) => {
    await t.query("DELETE FROM competitors WHERE id = $1 AND owner_id = $2", [competitorId, owner]);
    await t.query("DELETE FROM accounts WHERE id NOT IN (SELECT DISTINCT account_id FROM engagements)");
  });
}

/**
 * What the first live scans of competitor posts showed about likes: X may not share who liked
 * someone else's post. true / false once a scanned competitor post with likes has told us, else null.
 */
export async function competitorLikesReadable(mode?: DataMode): Promise<boolean | null> {
  const rows = await q<{ likes: number; coverage: string }>(
    `SELECT likes, coverage FROM posts WHERE owner_id = $1 AND source = $2 AND competitor_id IS NOT NULL
       AND coverage IS NOT NULL AND likes > 0 ORDER BY engagement_fetched_at DESC LIMIT 5`,
    [await me(), mode ?? (await dataMode())],
  );
  if (!rows.length) return null;
  return rows.some((r) => (JSON.parse(r.coverage) as { like?: { accessible?: number } }).like?.accessible);
}

export type { EngagementType };
