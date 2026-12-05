import "server-only";
import { z } from "zod";
import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { activeBusiness, audience, dataMode, economics, getPerson, listPosts, type AudienceRow, type PostRow } from "../data";
import { budget } from "../costs";
import { one } from "../db";
import { requireUser, runAsUser } from "../session";

/**
 * Read-only MCP tools. Every tool runs as the person who approved the client, through the same
 * per-user queries the app uses, so an agent only ever sees that person's posts, leads and costs.
 * Output is compact JSON with stable ids ("x:<id>") and cursor pagination.
 */

export const INSTRUCTIONS = `Engagement Intel finds the people who engaged with the user's own X (Twitter) posts and scores each one against the user's ideal customer profile (ICP).
- A "lead" is a person who liked, replied to, reposted or quoted one of the user's posts. Each has a verdict: qualified, maybe, not (no fit) or unscored, with a 0-100 score and a reason.
- Start with search_leads (all posts) or list_posts then get_post_leads (one post). Use get_person for someone's full engagement history.
- Ids are stable: posts are "x:<post id>", people are "x:<user id>". Pass next_cursor back as cursor to page.
- Everything here is read-only and free; nothing calls X or spends the user's budget.`;

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const VERDICTS = ["qualified", "maybe", "not", "unscored", "private"] as const;
const SIGNALS = ["like", "reply", "repost", "quote"] as const;

/** The app user id the bearer token belongs to (set by the /api/mcp route after verifying it). */
const userOf = (ctx: ServerContext): string | null => {
  const id = ctx.http?.authInfo?.extra?.userId;
  return typeof id === "string" ? id : null;
};

// ---------- shaping ----------

const xUrl = (handle: string) => `https://x.com/${handle}`;
const postUrl = (id: string | null) => (id ? `https://x.com/i/status/${id.replace(/^.*:/, "")}` : null);
const clip = (s: string | null, n: number) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s);
const verdictOf = (r: { user_verdict: string | null; ai_verdict: string | null; protected?: number | boolean | null }) =>
  r.user_verdict ?? r.ai_verdict ?? (r.protected ? "private" : "unscored");

function lead(r: AudienceRow) {
  const enr = r.enrichment ? (JSON.parse(r.enrichment) as { status: string; total_score: number; company_name: string | null; email: string | null; domain: string | null; linkedin_url?: string | null }) : null;
  return {
    id: r.account_id,
    handle: r.username,
    name: r.name,
    url: xUrl(r.username),
    bio: r.bio,
    website: r.website,
    followers: r.followers,
    verified: Boolean(r.verified),
    verdict: verdictOf(r),
    score: r.ai_score,
    edited_by_user: r.user_verdict != null && r.user_verdict !== r.ai_verdict,
    role: r.ai_role,
    company: r.ai_company,
    reason: r.ai_reason,
    signals: (r.types ?? "").split(",").filter(Boolean),
    wrote: (r.writes ?? []).map((w) => ({ type: w.type, text: clip(w.text, 500), url: postUrl(w.id), on_post: w.post })),
    trail: {
      posts: r.trail_posts,
      likes: r.trail_likes,
      replies: r.trail_replies,
      reposts: r.trail_reposts,
      quotes: r.trail_quotes,
      first_seen: r.first_seen,
      last_seen: r.last_seen,
    },
    enrichment: enr ? { status: enr.status, score: enr.total_score, company: enr.company_name, domain: enr.domain, email: enr.email, linkedin: enr.linkedin_url ?? null } : null,
    removed: r.removed_at != null,
  };
}

function post(p: PostRow) {
  return {
    id: p.id,
    url: p.url,
    text: clip(p.text, 400),
    created_at: p.created_at,
    metrics: { impressions: p.impressions, likes: p.likes, replies: p.replies, reposts: p.reposts, quotes: p.quotes },
    scanned_at: p.engagement_fetched_at,
    leads: { found: p.accessible, qualified: p.qualified, maybe: p.maybe },
    auto_monitor: Boolean(p.monitor),
    cost_usd: Number(p.cost.toFixed(4)),
  };
}

// ---------- pagination ----------

const cursorSchema = z.string().optional().describe("next_cursor from the previous page. Omit for the first page.");
const decodeCursor = (c?: string) => {
  if (!c) return 0;
  const n = Number(Buffer.from(c, "base64url").toString("utf8").replace(/^o:/, ""));
  return Number.isInteger(n) && n >= 0 ? n : 0;
};
function page<T>(all: T[], cursor: string | undefined, limit: number) {
  const start = decodeCursor(cursor);
  const items = all.slice(start, start + limit);
  const next = start + limit < all.length ? Buffer.from(`o:${start + limit}`).toString("base64url") : null;
  return { items, total: all.length, next_cursor: next };
}

const out = (data: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }] });
const fail = (message: string) => ({ content: [{ type: "text" as const, text: JSON.stringify({ error: message }) }], isError: true });

// ---------- lead filters ----------

const leadFilters = {
  verdict: z.array(z.enum(VERDICTS)).optional().describe("Keep only these verdicts. 'not' means no fit; 'private' is a protected account X hides, so it can't be scored. Default: all."),
  signal: z.array(z.enum(SIGNALS)).optional().describe("Keep only people who engaged in at least one of these ways."),
  min_followers: z.number().int().min(0).optional().describe("Minimum follower count."),
  engaged_since: z.string().optional().describe("ISO date or datetime. Keep people whose latest engagement with the user is on or after it (likes carry no time on X, so the post's date is used)."),
  include_removed: z.boolean().optional().describe("Include leads the user archived. Default false."),
  sort: z.enum(["score", "followers", "recent"]).optional().describe("score (default, best fit first), followers, or recent (latest engagement first)."),
  limit: z.number().int().min(1).max(100).optional().describe("Page size, 1-100. Default 25."),
  cursor: cursorSchema,
};

type LeadFilterArgs = {
  verdict?: (typeof VERDICTS)[number][];
  signal?: (typeof SIGNALS)[number][];
  min_followers?: number;
  engaged_since?: string;
  include_removed?: boolean;
  sort?: "score" | "followers" | "recent";
  limit?: number;
  cursor?: string;
  query?: string;
  post_id?: string;
};

async function findLeads(a: LeadFilterArgs) {
  const biz = await activeBusiness();
  let rows = await audience({ businessId: biz.id, postId: a.post_id, removed: a.include_removed ? "include" : "hide" });
  if (a.verdict?.length) rows = rows.filter((r) => a.verdict!.includes(verdictOf(r) as (typeof VERDICTS)[number]));
  if (a.signal?.length) rows = rows.filter((r) => (r.types ?? "").split(",").some((t) => a.signal!.includes(t as (typeof SIGNALS)[number])));
  if (a.min_followers != null) rows = rows.filter((r) => (r.followers ?? 0) >= a.min_followers!);
  if (a.engaged_since) {
    const since = new Date(a.engaged_since);
    if (Number.isNaN(since.getTime())) throw new Error("engaged_since must be an ISO date, e.g. 2026-12-01.");
    rows = rows.filter((r) => r.last_seen && new Date(r.last_seen) >= since);
  }
  if (a.query?.trim()) {
    const words = a.query.toLowerCase().split(/\s+/).filter(Boolean);
    rows = rows.filter((r) => {
      const hay = [r.username, r.name, r.bio, r.website, r.ai_role, r.ai_company, r.ai_reason, r.wrote].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }
  if (a.sort === "followers") rows.sort((x, y) => (y.followers ?? 0) - (x.followers ?? 0));
  if (a.sort === "recent") rows.sort((x, y) => (y.last_seen ?? "").localeCompare(x.last_seen ?? ""));
  const p = page(rows, a.cursor, a.limit ?? 25);
  return { business: biz.name, total: p.total, leads: p.items.map(lead), next_cursor: p.next_cursor };
}

// ---------- registration ----------

export function registerTools(server: McpServer) {
  /** Runs a tool as the token's user, turning thrown errors into a tool error the agent can read. */
  const as = <A,>(fn: (args: A) => Promise<unknown>) =>
    async (args: A, ctx: ServerContext) => {
      const id = userOf(ctx);
      if (!id) return fail("Not authorized.");
      try {
        return out(await runAsUser(id, () => fn(args)));
      } catch (e) {
        return fail(e instanceof Error ? e.message : "Something went wrong.");
      }
    };

  server.registerTool(
    "get_account",
    {
      title: "Get account",
      description:
        "Who is connected and their setup: X handle, whether data is live or synthetic (demo), the active business and its ICP, and the spend cap. Call this first if you need context about what a 'qualified' lead means for this user.",
      inputSchema: z.object({}),
      annotations: { ...READ_ONLY, title: "Get account" },
    },
    as(async () => {
      const u = await requireUser();
      const [biz, mode, b] = await Promise.all([activeBusiness(), dataMode(), budget()]);
      return {
        handle: u.username,
        name: u.name,
        data: mode,
        business: {
          name: biz.name,
          website: biz.website,
          product: biz.product_description,
          icp: biz.icp,
          industries: biz.industries,
          buyer_roles: biz.buyer_roles,
          secondary_relationships: biz.secondary_relationships,
          exclusions: biz.exclusions,
        },
        spend_usd: { spent: Number(b.spent.toFixed(4)), limit: b.limit, remaining: Number(b.remaining.toFixed(4)) },
      };
    }),
  );

  server.registerTool(
    "list_posts",
    {
      title: "List posts",
      description:
        "The user's own X posts, newest first, with engagement counts and how many leads were found, qualified and maybe on each. Use a post id with get_post_leads.",
      inputSchema: z.object({
        scanned_only: z.boolean().optional().describe("Only posts whose engagers have been scanned (have leads). Default false."),
        since: z.string().optional().describe("ISO date. Only posts created on or after it."),
        until: z.string().optional().describe("ISO date. Only posts created before it."),
        query: z.string().optional().describe("Case-insensitive text the post must contain."),
        limit: z.number().int().min(1).max(50).optional().describe("Page size, 1-50. Default 20."),
        cursor: cursorSchema,
      }),
      annotations: { ...READ_ONLY, title: "List posts" },
    },
    as(async (a: { scanned_only?: boolean; since?: string; until?: string; query?: string; limit?: number; cursor?: string }) => {
      const biz = await activeBusiness();
      let rows = await listPosts(biz.id);
      if (a.scanned_only) rows = rows.filter((p) => p.engagement_fetched_at);
      if (a.since) rows = rows.filter((p) => p.created_at >= new Date(a.since!).toISOString());
      if (a.until) rows = rows.filter((p) => p.created_at < new Date(a.until!).toISOString());
      if (a.query) rows = rows.filter((p) => p.text.toLowerCase().includes(a.query!.toLowerCase()));
      const p = page(rows, a.cursor, a.limit ?? 20);
      return { total: p.total, posts: p.items.map(post), next_cursor: p.next_cursor };
    }),
  );

  server.registerTool(
    "get_post_leads",
    {
      title: "Get a post's leads",
      description:
        "People who engaged with one of the user's posts, best fit first, with verdict, score, the AI's reason, what they wrote, and their engagement trail across all the user's posts. Filter by verdict, signal, followers or recency.",
      inputSchema: z.object({ post_id: z.string().describe('Post id from list_posts, e.g. "x:1865432101234567890". A bare X post id or post URL also works.'), ...leadFilters }),
      annotations: { ...READ_ONLY, title: "Get a post's leads" },
    },
    as(async (a: LeadFilterArgs & { post_id: string }) => {
      const owner = await requireUser();
      let id = normalizePostId(a.post_id);
      // A post URL can also name someone else's post the user checked (stored as xu:<owner>:<id>).
      const m = id.match(/^x:(\d+)$/);
      if (m && !(await one("SELECT 1 FROM posts WHERE id = $1 AND owner_id = $2", [id, owner.id]))) id = `xu:${owner.id}:${m[1]}`;
      if (!(await one("SELECT 1 FROM posts WHERE id = $1 AND owner_id = $2", [id, owner.id]))) throw new Error(`No post ${a.post_id} for this user. Use list_posts to find post ids.`);
      return { post_id: id, ...(await findLeads({ ...a, post_id: id })) };
    }),
  );

  server.registerTool(
    "search_leads",
    {
      title: "Search leads",
      description:
        "Search every lead across all of the user's posts. `query` matches handle, name, bio, website, the AI's role/company/reason and what they wrote (all words must match). Combine with filters, e.g. verdict=[qualified] and signal=[reply] for warm buyers.",
      inputSchema: z.object({ query: z.string().optional().describe('Words to match, e.g. "founder fintech". Omit to list all.'), ...leadFilters }),
      annotations: { ...READ_ONLY, title: "Search leads" },
    },
    as((a: LeadFilterArgs) => findLeads(a)),
  );

  server.registerTool(
    "get_person",
    {
      title: "Get person",
      description:
        "One person's full profile, verdict and every engagement with the user's posts (which post, how, when, and the text of replies and quotes). Accepts a person id from the lead tools or an X handle.",
      inputSchema: z.object({ person: z.string().describe('Person id like "x:44196397", or an X handle like "@jack".') }),
      annotations: { ...READ_ONLY, title: "Get person" },
    },
    as(async (a: { person: string }) => {
      const owner = await requireUser();
      let id = a.person.trim();
      if (!/^x:\d+$/.test(id)) {
        const handle = id.replace(/^@/, "").replace(/^https?:\/\/(x|twitter)\.com\//, "").split(/[/?]/)[0];
        const row = await one<{ id: string }>(
          `SELECT a.id FROM accounts a WHERE lower(a.username) = lower($1)
             AND EXISTS (SELECT 1 FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $2 WHERE e.account_id = a.id) LIMIT 1`,
          [handle, owner.id],
        );
        if (!row) throw new Error(`@${handle} hasn't engaged with this user's scanned posts.`);
        id = row.id;
      }
      const biz = await activeBusiness();
      const p = await getPerson(id, biz.id);
      if (!p) throw new Error(`${a.person} hasn't engaged with this user's scanned posts.`);
      return {
        id: p.account_id,
        handle: p.username,
        name: p.name,
        url: xUrl(p.username),
        bio: p.bio,
        website: p.website,
        followers: p.followers,
        verified: Boolean(p.verified),
        verdict: verdictOf(p),
        score: p.ai_score,
        edited_by_user: p.user_verdict != null && p.user_verdict !== p.ai_verdict,
        role: p.ai_role,
        company: p.ai_company,
        reason: p.ai_reason,
        scored_at: p.scored_at,
        removed: p.removed_at != null,
        trail: { posts: p.trail_posts, likes: p.trail_likes, replies: p.trail_replies, reposts: p.trail_reposts, quotes: p.trail_quotes, first_seen: p.first_seen, last_seen: p.last_seen },
        engagements: p.events.map((e) => ({
          type: e.type,
          at: e.occurred_at ?? e.post_created_at,
          post: { id: e.post_id, url: e.post_url, text: clip(e.post_text, 200) },
          text: clip(e.content, 1000),
          url: postUrl(e.ref_post_id),
        })),
      };
    }),
  );

  server.registerTool(
    "get_economics",
    {
      title: "Get economics",
      description:
        "What scanning has cost and returned: spend vs cap, and per post and per category the impressions, engagement, leads found, relevant leads, relevant per 1k impressions, X and AI cost, and cost per relevant lead.",
      inputSchema: z.object({}),
      annotations: { ...READ_ONLY, title: "Get economics" },
    },
    as(async () => {
      const biz = await activeBusiness();
      const [e, b] = await Promise.all([economics(biz.id), budget()]);
      const row = (r: Awaited<ReturnType<typeof economics>>["total"]) => ({
        posts: r.posts,
        impressions: r.impressions,
        engagement: r.engagement,
        leads_found: r.accessible,
        relevant: r.relevant,
        relevant_per_1k_impressions: r.per1k == null ? null : Number(r.per1k.toFixed(3)),
        cost_usd: Number(r.cost.toFixed(4)),
        x_cost_usd: Number(r.xCost.toFixed(4)),
        ai_cost_usd: Number(r.aiCost.toFixed(4)),
        cost_per_relevant_usd: r.costPerRelevant == null ? null : Number(r.costPerRelevant.toFixed(4)),
        conversations: r.conversations,
        opportunities: r.opportunities,
      });
      return {
        spend_usd: { spent: Number(b.spent.toFixed(4)), limit: b.limit, remaining: Number(b.remaining.toFixed(4)) },
        total: row(e.total),
        by_category: e.byCategory.map((c) => ({ category: c.key, ...row(c) })),
        by_post: e.byPost.map((p) => ({ post_id: p.key, text: clip(p.label, 120), ...row(p) })),
      };
    }),
  );
}

function normalizePostId(s: string) {
  const t = s.trim();
  if (/^x:\d+$/.test(t)) return t;
  const m = t.match(/status(?:es)?\/(\d+)/) ?? t.match(/^(\d+)$/);
  return m ? `x:${m[1]}` : t;
}
