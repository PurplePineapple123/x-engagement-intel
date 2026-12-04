import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { one, q, tx } from "./db";
import { SQL_NOW } from "./schema";
import { env, gates } from "./config";
import { assertWithinBudget, recordCall } from "./costs";
import { REMOVED_SQL, TRAIL_SQL, activeBusiness, type Business } from "./data";
import { runAsUser } from "./session";
import { demoAiOn, demoScorer } from "./demo-ai";

/**
 * AI scoring: Claude reads each engaged account's public profile and what they wrote,
 * and sorts them into qualified / maybe / not for the active business's ICP.
 * The person's corrections (user_verdict) are fed back in as examples on the next run.
 */

export const VERDICTS = [
  { value: "qualified", label: "Qualified" },
  { value: "maybe", label: "Maybe" },
  { value: "not", label: "Not qualified" },
] as const;
export type Verdict = (typeof VERDICTS)[number]["value"];

export interface ScoreInput {
  ref: string; // short id used inside the prompt
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  followers: number | null;
  verified: boolean;
  engagement: string[]; // like | repost | reply | quote
  wrote: string[]; // reply / quote text
  /** Engagement trail across all of the founder's posts, not just this one. */
  history?: History;
  /** They follow the founder. `on` is when a follower check first saw them (null: already following when tracking began). */
  followed?: { on: string | null };
}

export interface History {
  posts_engaged: number;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  first_seen: string | null;
  last_seen: string | null;
  /** Replies / quotes they wrote on the founder's other posts. */
  earlier_writes: string[];
}

export interface ScoreResult {
  ref: string;
  verdict: Verdict;
  score: number;
  role: string | null;
  company: string | null;
  reason: string;
}

const ResultSchema = z.object({
  people: z.array(
    z.object({
      ref: z.string(),
      verdict: z.enum(["qualified", "maybe", "not"]),
      score: z.number().int().min(0).max(100),
      role: z.string().nullable(),
      company: z.string().nullable(),
      reason: z.string(),
    }),
  ),
});

export interface Example {
  input: Omit<ScoreInput, "ref">;
  verdict: Verdict;
}

export type Scorer = (args: { business: Business; people: ScoreInput[]; examples: Example[]; context?: string; model?: string }) => Promise<{
  results: ScoreResult[];
  costUsd: number;
  model: string;
}>;

/** $ per 1M tokens (input, output). Unknown models fall back to Opus pricing. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
const price = (model: string) => PRICES[model] ?? PRICES["claude-opus-5-5"];

/** Rough per-person cost, for the estimate shown before a scan. */
export function estimateScoringCost(people: number, model = env.scoringModel()) {
  const [inp, out] = price(model);
  // ~250 input tokens and ~90 output tokens per person, plus ~1.5K prompt tokens per batch of 25.
  const batches = Math.ceil(people / BATCH);
  return (people * 250 + batches * 1500) * (inp / 1e6) + people * 90 * (out / 1e6);
}

const BATCH = 25;

/** Company names of tracked competitors: people who work at them are never a fit. */
async function competitorCompanies(owner: string, mode: string): Promise<string[]> {
  const rows = await q<{ n: string }>(
    "SELECT DISTINCT COALESCE(NULLIF(TRIM(company), ''), name, username) AS n FROM competitors WHERE owner_id = $1 AND source = $2",
    [owner, mode],
  );
  return rows.map((r) => r.n).filter(Boolean).slice(0, 30);
}

function describeBusiness(b: Business) {
  const lines = [
    `Company: ${b.name}${b.website ? ` (${b.website})` : ""}`,
    b.product_description && `What it sells: ${b.product_description}`,
    b.icp && `Ideal customer: ${b.icp}`,
    b.industries.length && `Target industries: ${b.industries.join("; ")}`,
    b.buyer_roles.length && `Buyer roles: ${b.buyer_roles.join("; ")}`,
    b.secondary_relationships.length && `Also worth knowing (partners, investors, agencies): ${b.secondary_relationships.join("; ")}`,
    b.exclusions && `Exclusions: ${b.exclusions}`,
    b.competitors?.length && `Competitors the founder tracks (people who work at these are "not", whatever their role): ${b.competitors.join("; ")}`,
  ];
  return lines.filter(Boolean).join("\n");
}

const personJson = (p: Omit<ScoreInput, "ref"> & { ref?: string }) =>
  JSON.stringify({
    ...(p.ref ? { ref: p.ref } : {}),
    handle: `@${p.username}`,
    name: p.name,
    bio: p.bio,
    website: p.website,
    followers: p.followers,
    verified: p.verified,
    engaged_by: p.engagement.length ? p.engagement : undefined,
    followed_you: p.followed ? (p.followed.on ? `new follower since ${p.followed.on.slice(0, 10)}` : true) : undefined,
    wrote: p.wrote.length ? p.wrote : undefined,
    history:
      p.history && p.history.posts_engaged > 1
        ? {
            posts_engaged: p.history.posts_engaged,
            likes: p.history.likes,
            replies: p.history.replies,
            reposts: p.history.reposts,
            quotes: p.history.quotes,
            first_seen: p.history.first_seen?.slice(0, 10),
            last_seen: p.history.last_seen?.slice(0, 10),
            earlier_writes: p.history.earlier_writes.length ? p.history.earlier_writes : undefined,
          }
        : undefined,
  });

const SYSTEM = `You qualify sales leads from people who engaged with a founder's posts on X.

For each person, decide whether they could plausibly buy from (or be a valuable relationship for) the company described below, using only the public profile and what they wrote. Return:
- verdict: "qualified" (a likely buyer or decision-maker at a fitting company, or a strong partner/investor fit), "maybe" (plausible but the profile lacks evidence), or "not" (no fit, a pure consumer, a bot, a giveaway/engagement account, or someone selling to the same audience).
- score: 0-100, how likely they are a fit.
- role and company: as stated or clearly implied by the profile, else null. Never invent them.
- reason: one short sentence a busy founder can scan, citing the evidence (a phrase from the bio, their website, or what they wrote). If evidence is thin, say so.

Repeat engagement: "history" (when present) counts everything the person has done across the founder's posts over time: how many posts they engaged with, totals by type, first and last seen, and what they wrote elsewhere. Someone who keeps coming back, especially with replies or quotes, is paying attention and is a warmer lead: raise the score for a person who already fits, and say so briefly in the reason (e.g. "engaged with 5 of your posts since March"). Repeat engagement alone never makes someone "qualified": a loyal fan with no business fit stays "not", and a thin profile with heavy engagement is at most "maybe". No history means this is their first engagement; do not penalise that.

Buyer first: decide whether the person's own company matches the ideal customer before considering partner or investor fit. A company that itself fits the ICP (for example, it charges its own customers on a recurring basis when the ICP is subscription businesses) is a buyer even if it also sells to the same audience; that makes it a buyer who could also partner, never only a partner. "Selling to the same audience" makes someone "not" only when they are a direct competitor offering what this company sells, or have no fit as a buyer themselves.

Following: "followed_you" means they follow the founder's account ("new follower since <date>" means they followed recently). Choosing to follow is a deliberate intent signal, warmer than a single like; a recent follow combined with engagement is warmer still, so raise the score for someone who already fits and mention it briefly (e.g. "followed you this week"). Following alone never makes someone "qualified", and someone who only followed (no engagement) is judged on their profile like anyone else.

Rules: judge the role and company, not the person. Do not infer sensitive characteristics. Unknown stays unknown: an empty bio is "maybe" or "not", never "qualified". A reply or quote that shows the problem the company solves counts as strong evidence. Return one entry per input ref.`;

export const claudeScorer: Scorer = async ({ business, people, examples, context, model: override }) => {
  const client = new Anthropic();
  const model = override ?? env.scoringModel();
  const ex = examples.length
    ? `\n\nThe founder corrected these earlier verdicts. Follow their judgment for similar profiles:\n${examples
        .map((e) => `${personJson(e.input)} -> ${e.verdict}`)
        .join("\n")}`
    : "";
  const response = await client.messages.parse({
    model,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(ResultSchema) },
    system: [{ type: "text", text: `${SYSTEM}\n\n${describeBusiness(business)}${ex}`, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: `${context ? `${context}\n\n` : ""}People to qualify (one JSON object per line):\n${people.map(personJson).join("\n")}` }],
  });
  if (response.stop_reason === "refusal") throw new Error("Claude declined to score this batch.");
  if (!response.parsed_output) throw new Error(`Scoring returned no usable result (stop reason: ${response.stop_reason}).`);
  const [inp, out] = price(model);
  const u = response.usage;
  const inputTokens = u.input_tokens + (u.cache_creation_input_tokens ?? 0) * 1.25 + (u.cache_read_input_tokens ?? 0) * 0.1;
  const costUsd = inputTokens * (inp / 1e6) + u.output_tokens * (out / 1e6);
  return { results: response.parsed_output.people, costUsd, model };
};

let scorerOverride: Scorer | null = null;
/** Tests swap in a deterministic scorer; nothing in the app calls this. */
export function setScorerForTests(s: Scorer | null) {
  scorerOverride = s;
}
/** True when scoring can run (AI scoring on, or a test scorer is set). */
export const scoringAvailable = () => Boolean(scorerOverride) || gates.autoQualification() || demoAiOn();

interface Row {
  account_id: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  followers: number | null;
  verified: number;
  protected: number;
  source: "live" | "synthetic";
  types: string;
  wrote: string | null;
}

interface TrailRow {
  account_id: string;
  trail_posts: number;
  trail_likes: number;
  trail_replies: number;
  trail_reposts: number;
  trail_quotes: number;
  first_seen: string | null;
  last_seen: string | null;
}

const ROW_SQL = `SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.followers, a.verified, a.protected, a.source,
    string_agg(DISTINCT e.type, ',') AS types,
    string_agg(DISTINCT e.content, E'\\n---\\n') AS wrote
  FROM accounts a JOIN engagements e ON e.account_id = a.id`;

const toInput = (r: Row, ref: string, history?: History, followed?: { on: string | null }): ScoreInput => ({
  ...(history ? { history } : {}),
  ...(followed ? { followed } : {}),
  ref,
  username: r.username,
  name: r.name,
  bio: r.bio,
  website: r.website,
  followers: r.followers,
  verified: Boolean(r.verified),
  engagement: r.types ? r.types.split(",") : [],
  wrote: r.wrote ? r.wrote.split("\n---\n").map((t) => t.slice(0, 500)).slice(0, 3) : [],
});

async function feedbackExamples(businessId: number, limit = 20): Promise<Example[]> {
  const rows = await q<Row & { user_verdict: Verdict }>(
    `${ROW_SQL} JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $1
     WHERE s.user_verdict IS NOT NULL AND a.protected = 0
     GROUP BY a.id, s.user_verdict, s.feedback_at ORDER BY s.feedback_at DESC LIMIT $2`,
    [businessId, limit],
  );
  return rows.map((r) => {
    const { ref: _ref, ...input } = toInput(r, "");
    void _ref;
    return { input, verdict: r.user_verdict };
  });
}

/**
 * True when a person has no score yet, or has engaged with more of the owner's posts than when they were scored.
 * Scores from before trails existed (trail_posts NULL) count as one post.
 */
const NEEDS_SCORE = `(s.account_id IS NULL OR COALESCE(s.trail_posts, 1) < COALESCE(t.trail_posts, 1))`;

/** Each person's engagement trail across the owner's posts, with what they wrote on posts other than this one. */
async function trailFor(owner: string, postId: string, accountIds: string[]): Promise<Map<string, History>> {
  if (!accountIds.length) return new Map();
  const totals = await q<TrailRow>(`SELECT * FROM (${TRAIL_SQL("$1")}) t WHERE t.account_id = ANY($2::text[])`, [owner, accountIds]);
  const writes = await q<{ account_id: string; content: string }>(
    `SELECT e.account_id, e.content FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $1
     WHERE e.account_id = ANY($2::text[]) AND e.post_id <> $3 AND e.content IS NOT NULL
     ORDER BY COALESCE(e.occurred_at, p.created_at) DESC`,
    [owner, accountIds, postId],
  );
  const out = new Map<string, History>();
  for (const t of totals) {
    out.set(t.account_id, {
      posts_engaged: t.trail_posts,
      likes: t.trail_likes,
      replies: t.trail_replies,
      reposts: t.trail_reposts,
      quotes: t.trail_quotes,
      first_seen: t.first_seen,
      last_seen: t.last_seen,
      earlier_writes: [],
    });
  }
  for (const w of writes) {
    const h = out.get(w.account_id);
    if (h && h.earlier_writes.length < 3) h.earlier_writes.push(w.content.slice(0, 300));
  }
  return out;
}

/** Told to Claude when the post is a competitor's rather than the founder's own. */
export function competitorContext(username: string, company: string | null) {
  return `Context: these people engaged with a post by @${username}${company ? ` (${company})` : ""}, a competitor or adjacent brand the founder tracks, not with the founder's own post. Engaging with a competitor shows interest in the category, so a fitting profile is a warm lead. People who work for that competitor and fans with no business role are "not". Their "history" (if any) is about the founder's own posts.`;
}

/**
 * Scores every account that engaged with a post and has no score yet for this business
 * (pass rescore to redo them all). Protected accounts are skipped: we store no profile for them.
 * Leads the owner removed are never sent, so removing "Not a fit" people also saves AI cost on rescans.
 */
export async function scorePost(
  postId: string,
  business: Business,
  opts: { rescore?: boolean; onProgress?: (done: number, total: number) => Promise<void> } = {},
) {
  const scorer = activeScorer();
  const post = await one<{ owner_id: string | null; comp_username: string | null; comp_company: string | null }>(
    "SELECT p.owner_id, c.username AS comp_username, c.company AS comp_company FROM posts p LEFT JOIN competitors c ON c.id = p.competitor_id WHERE p.id = $1",
    [postId],
  );
  const owner = post?.owner_id ?? "";
  const context = post?.comp_username ? competitorContext(post.comp_username, post.comp_company) : undefined;
  // New people, plus anyone who has engaged with more of the owner's posts since they were last scored.
  const rows = await q<Row>(
    `WITH trail AS (${TRAIL_SQL("$3")})
     ${ROW_SQL}
     LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
     LEFT JOIN trail t ON t.account_id = a.id
     WHERE e.post_id = $1 AND a.protected = 0 AND NOT ${REMOVED_SQL("a.id", "$3")} ${opts.rescore ? "" : `AND ${NEEDS_SCORE}`}
     GROUP BY a.id`,
    [postId, business.id, owner],
  );
  if (!rows.length) return { scored: 0, costUsd: 0 };
  await opts.onProgress?.(0, rows.length);
  const examples = await feedbackExamples(business.id);
  const trails = await trailFor(owner, postId, rows.map((r) => r.account_id));
  const onBatch = opts.onProgress && ((done: number) => opts.onProgress!(done, rows.length));
  return scoreRows(rows, { business, owner, scorer, examples, trails, postId, context, onBatch });
}

/** Sends rows to Claude in batches of 25 (4 at a time), records the cost, and saves each verdict unless dryRun. */
async function scoreRows(
  rows: Row[],
  o: {
    business: Business;
    owner: string;
    scorer: Scorer;
    examples: Example[];
    trails: Map<string, History>;
    postId?: string;
    dryRun?: boolean;
    context?: string;
    /** Score with this model instead of AI_SCORING_MODEL (model comparisons). */
    model?: string;
    /** After each batch is saved, with how many people are scored so far. */
    onBatch?: (done: number) => Promise<void>;
  },
): Promise<{ scored: number; costUsd: number; results: (ScoreResult & { account_id: string })[] }> {
  const mode = rows[0]?.source ?? "synthetic";
  const follows = await followsFor(o.owner, rows.map((r) => r.account_id));
  const business = { ...o.business, competitors: o.owner ? await competitorCompanies(o.owner, mode) : [] };
  const batches: Row[][] = [];
  for (let i = 0; i < rows.length; i += BATCH) batches.push(rows.slice(i, i + BATCH));

  let scored = 0;
  let total = 0;
  const all: (ScoreResult & { account_id: string })[] = [];
  // A few batches at a time keeps a 300-person post to well under a minute.
  for (let i = 0; i < batches.length; i += 4) {
    await Promise.all(
      batches.slice(i, i + 4).map(async (batch) => {
        const inputs = batch.map((r, j) => toInput(r, `p${j + 1}`, o.trails.get(r.account_id), follows.get(r.account_id)));
        const byRef = new Map(inputs.map((inp, j) => [inp.ref, batch[j]]));
        const { results, costUsd, model } = await o.scorer({ business, people: inputs, examples: o.examples, context: o.context, model: o.model });
        total += costUsd;
        await recordCall({
          platform: "anthropic",
          mode,
          endpoint: `POST /v1/messages (${model})`,
          status: 200,
          usage: {},
          costUsd,
          postId: o.postId,
          note: o.dryRun ? `ICP preview on ${results.length} accounts` : `scored ${results.length} ${o.postId === undefined && rows.every((r) => !r.types) ? "followers" : "accounts"}`,
        });
        for (const r of results) {
          const row = byRef.get(r.ref);
          if (row) all.push({ ...r, account_id: row.account_id });
        }
        if (o.dryRun) return;
        await tx(async (t) => {
          for (const r of results) {
            const row = byRef.get(r.ref);
            if (!row) continue;
            await t.query(
              `INSERT INTO ai_scores (account_id, business_id, verdict, score, role, company, reason, model, trail_posts, followed, scored_at)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${SQL_NOW})
               ON CONFLICT (account_id, business_id) DO UPDATE SET verdict=excluded.verdict, score=excluded.score, role=excluded.role,
                 company=excluded.company, reason=excluded.reason, model=excluded.model, trail_posts=excluded.trail_posts,
                 followed=excluded.followed, scored_at=excluded.scored_at`,
              [
                row.account_id,
                o.business.id,
                r.verdict,
                Math.round(r.score),
                r.role,
                r.company,
                r.reason,
                model,
                // Followers who never engaged have a trail of 0, so a first engagement later re-scores them.
                o.trails.get(row.account_id)?.posts_engaged ?? (row.types ? 1 : 0),
                follows.has(row.account_id) ? 1 : 0,
              ],
            );
            scored++;
          }
        });
        await o.onBatch?.(scored);
      }),
    );
  }
  return { scored, costUsd: total, results: all };
}

function activeScorer(): Scorer {
  const scorer = scorerOverride ?? (gates.autoQualification() ? claudeScorer : demoAiOn() ? demoScorer : null);
  if (!scorer) throw new Error("AI scoring is off. Set AI_SCORING=on and ANTHROPIC_API_KEY.");
  return scorer;
}

/** Everyone this business has already scored, across all of the owner's posts (one row per person). */
async function scoredPeople(businessId: number, owner: string, where = "", limit?: number) {
  return q<Row & { verdict: Verdict; user_verdict: Verdict | null; reason: string | null }>(
    `${ROW_SQL.replace("AS wrote", "AS wrote, s.verdict, s.user_verdict, s.reason")} JOIN posts p ON p.id = e.post_id AND p.owner_id = $2
     JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $1
     WHERE a.protected = 0 AND NOT ${REMOVED_SQL("a.id", "$2")} ${where}
     GROUP BY a.id, s.verdict, s.user_verdict, s.reason, s.feedback_at, s.scored_at
     ORDER BY s.feedback_at DESC NULLS LAST, s.scored_at DESC${limit ? ` LIMIT ${Math.floor(limit)}` : ""}`,
    [businessId, owner],
  );
}

/** How many people a business has scored and reviewed, and what re-scoring them all would cost. */
export async function icpStats(businessId: number, owner: string) {
  const r = await one<{ scored: number; reviewed: number }>(
    `SELECT COUNT(DISTINCT s.account_id)::int AS scored, COUNT(DISTINCT s.account_id) FILTER (WHERE s.user_verdict IS NOT NULL)::int AS reviewed
     FROM ai_scores s JOIN accounts a ON a.id = s.account_id AND a.protected = 0
     WHERE s.business_id = $1 AND NOT ${REMOVED_SQL("s.account_id", "$2")} AND EXISTS (SELECT 1 FROM engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $2 WHERE e.account_id = s.account_id)`,
    [businessId, owner],
  );
  const scored = r?.scored ?? 0;
  const reviewed = r?.reviewed ?? 0;
  return { scored, reviewed, rescoreEstimate: estimateScoringCost(scored), previewPeople: previewSize(reviewed, scored), previewEstimate: estimateScoringCost(previewSize(reviewed, scored)) };
}

const PREVIEW_REVIEWED = 40;
const PREVIEW_OTHERS = 20;
const previewSize = (reviewed: number, scored: number) => Math.min(reviewed, PREVIEW_REVIEWED) + Math.min(scored - reviewed, PREVIEW_OTHERS);

/** Re-scores everyone this business has scored, across all posts, with its current ICP. */
export async function rescoreBusiness(business: Business, owner: string) {
  const scorer = activeScorer();
  const engaged = await scoredPeople(business.id, owner);
  // Followers who never engaged aren't in scoredPeople (it joins engagements); rescore them too.
  const ids = new Set(engaged.map((r) => r.account_id));
  const rows = [...engaged, ...(await q<Row>(FOLLOWER_ROWS(true), [owner, business.id, null, 100000])).filter((r) => !ids.has(r.account_id))];
  if (!rows.length) return { scored: 0, costUsd: 0 };
  if (rows.some((r) => r.source === "live")) await assertWithinBudget(estimateScoringCost(rows.length));
  const examples = await feedbackExamples(business.id);
  const trails = await trailFor(owner, "", rows.map((r) => r.account_id));
  const { scored, costUsd } = await scoreRows(rows, { business, owner, scorer, examples, trails });
  return { scored, costUsd };
}

export interface Flip {
  account_id: string;
  username: string;
  name: string | null;
  before: Verdict;
  after: Verdict;
  yours: Verdict | null;
  reason: string;
}

/**
 * Dry run of a proposed ICP: scores the people you reviewed (up to 40) plus 20 others, without your
 * corrections as examples so the ICP is judged on its own, and saves nothing. Returns who would flip
 * and how often the AI would agree with your reviews before and after.
 */
export async function previewIcp(business: Business, owner: string) {
  const scorer = activeScorer();
  const reviewed = await scoredPeople(business.id, owner, "AND s.user_verdict IS NOT NULL", PREVIEW_REVIEWED);
  const others = await scoredPeople(business.id, owner, "AND s.user_verdict IS NULL", PREVIEW_OTHERS);
  const rows = [...reviewed, ...others];
  if (!rows.length) throw new Error("Nobody has been scored for this business yet, so there is nothing to compare against.");
  if (rows.some((r) => r.source === "live")) await assertWithinBudget(estimateScoringCost(rows.length));
  const trails = await trailFor(owner, "", rows.map((r) => r.account_id));
  const { results, costUsd } = await scoreRows(rows, { business, owner, scorer, examples: [], trails, dryRun: true });
  const byId = new Map(results.map((r) => [r.account_id, r]));
  const flips: Flip[] = [];
  let agreeBefore = 0;
  let agreeAfter = 0;
  for (const row of rows) {
    const r = byId.get(row.account_id);
    if (!r) continue;
    if (row.user_verdict) {
      if (row.verdict === row.user_verdict) agreeBefore++;
      if (r.verdict === row.user_verdict) agreeAfter++;
    }
    if (r.verdict !== row.verdict) {
      flips.push({ account_id: row.account_id, username: row.username, name: row.name, before: row.verdict, after: r.verdict, yours: row.user_verdict, reason: r.reason });
    }
  }
  // Flips that fix a disagreement with you first, then ones that break an agreement, then the rest.
  const rank = (f: Flip) => (f.yours ? (f.after === f.yours ? 0 : 1) : 2);
  flips.sort((a, b) => rank(a) - rank(b));
  return { tested: results.length, reviewed: reviewed.length, agreeBefore, agreeAfter, flips, costUsd };
}

export interface ModelRun {
  model: string;
  tested: number;
  /** Same verdict as the reference (your correction, else the saved verdict). */
  agree: number;
  /** Of the reference's qualified people, how many this model also called qualified. */
  qualifiedKept: number;
  qualifiedRef: number;
  /** People this model called qualified that the reference didn't. */
  qualifiedExtra: number;
  counts: Record<Verdict, number>;
  costUsd: number;
  flips: { username: string; ref: Verdict; got: Verdict; reason: string }[];
}

/**
 * Scores a sample of already-scored people with each model and compares them with the saved verdicts
 * (your correction wins). Saves no verdicts; the AI spend is recorded like any other call.
 * The sample takes every qualified person and every correction first, so the misses that matter show up.
 */
export async function compareModels(business: Business, owner: string, models: string[], size = 80) {
  const scorer = scorerOverride ?? claudeScorer;
  const first = await scoredPeople(business.id, owner, "AND (s.user_verdict IS NOT NULL OR s.verdict = 'qualified')", size);
  const seen = new Set(first.map((r) => r.account_id));
  const rest = (await scoredPeople(business.id, owner, "AND s.user_verdict IS NULL AND s.verdict <> 'qualified'"))
    .filter((r) => !seen.has(r.account_id))
    .sort((a, b) => (a.account_id < b.account_id ? -1 : 1));
  // Spread the rest evenly over maybe / not so neither dominates.
  const maybes = rest.filter((r) => r.verdict === "maybe");
  const nots = rest.filter((r) => r.verdict === "not");
  const room = Math.max(0, size - first.length);
  const rows = [...first, ...maybes.slice(0, Math.ceil(room / 2)), ...nots.slice(0, Math.floor(room / 2))];
  if (!rows.length) throw new Error("Nobody has been scored yet, so there is nothing to compare against.");
  const trails = await trailFor(owner, "", rows.map((r) => r.account_id));
  const runs: ModelRun[] = [];
  for (const model of models) {
    if (rows.some((r) => r.source === "live")) await assertWithinBudget(estimateScoringCost(rows.length, model));
    const { results, costUsd } = await scoreRows(rows, { business, owner, scorer, examples: await feedbackExamples(business.id), trails, dryRun: true, model });
    const byId = new Map(results.map((r) => [r.account_id, r]));
    const run: ModelRun = { model, tested: 0, agree: 0, qualifiedKept: 0, qualifiedRef: 0, qualifiedExtra: 0, counts: { qualified: 0, maybe: 0, not: 0 }, costUsd, flips: [] };
    for (const row of rows) {
      const r = byId.get(row.account_id);
      if (!r) continue;
      const ref = row.user_verdict ?? row.verdict;
      run.tested++;
      run.counts[r.verdict]++;
      if (r.verdict === ref) run.agree++;
      else run.flips.push({ username: row.username, ref, got: r.verdict, reason: r.reason });
      if (ref === "qualified") {
        run.qualifiedRef++;
        if (r.verdict === "qualified") run.qualifiedKept++;
      } else if (r.verdict === "qualified") run.qualifiedExtra++;
    }
    runs.push(run);
  }
  return { sample: rows.length, runs };
}

/** Runs any model comparison an admin queued (a model_compares row with no result yet). Called by the hourly cron. */
export async function runQueuedModelCompares() {
  const rows = await q<{ id: number; owner_id: string; models: string }>(
    "SELECT id, owner_id, models FROM model_compares WHERE finished_at IS NULL AND started_at IS NULL ORDER BY id LIMIT 1",
  );
  const out: { id: number; ok: boolean }[] = [];
  for (const r of rows) {
    await q(`UPDATE model_compares SET started_at = ${SQL_NOW} WHERE id = $1`, [r.id]);
    try {
      const models = r.models.split(",").map((m) => m.trim()).filter(Boolean);
      const result = await runAsUser(r.owner_id, async () => compareModels(await activeBusiness(), r.owner_id, models));
      await q(`UPDATE model_compares SET finished_at = ${SQL_NOW}, result = $2 WHERE id = $1`, [r.id, JSON.stringify(result)]);
      out.push({ id: r.id, ok: true });
    } catch (e) {
      await q(`UPDATE model_compares SET finished_at = ${SQL_NOW}, error = $2 WHERE id = $1`, [r.id, e instanceof Error ? e.message : String(e)]);
      out.push({ id: r.id, ok: false });
    }
  }
  return out;
}

/** Whether each person follows the owner, and since when a follower check first saw them (null: already following when tracking began). */
async function followsFor(owner: string, accountIds: string[]) {
  const rows = accountIds.length
    ? await q<{ account_id: string; first_seen_at: string; baseline: number }>(
        "SELECT account_id, first_seen_at, baseline FROM follows WHERE owner_id = $1 AND account_id = ANY($2::text[])",
        [owner, accountIds],
      )
    : [];
  return new Map(rows.map((r) => [r.account_id, { on: r.baseline ? null : r.first_seen_at }]));
}

/**
 * Followers of $1, scored for business $2, from data source $3 (null: any), at most $4.
 * scored=false: those still needing a verdict (never scored, or scored before the app knew they follow you).
 * scored=true: followers who already have a verdict (for a full rescore).
 */
const FOLLOWER_ROWS = (scored: boolean) => `SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.followers, a.verified, a.protected, a.source,
    COALESCE(string_agg(DISTINCT e.type, ','), '') AS types,
    string_agg(DISTINCT e.content, E'\\n---\\n') AS wrote
  FROM follows f JOIN accounts a ON a.id = f.account_id
  LEFT JOIN (engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $1) ON e.account_id = a.id
  LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
  WHERE f.owner_id = $1 AND ($3::text IS NULL OR a.source = $3) AND a.protected = 0 AND NOT ${REMOVED_SQL("a.id", "$1")}
    AND ${scored ? "s.account_id IS NOT NULL" : "(s.account_id IS NULL OR COALESCE(s.followed, 0) = 0)"}
  GROUP BY a.id, f.first_seen_at ORDER BY f.first_seen_at DESC LIMIT $4`;

export async function followersToScore(owner: string, businessId: number, mode: "live" | "synthetic", limit = 1000) {
  return q<Row>(FOLLOWER_ROWS(false), [owner, businessId, mode, limit]);
}

/** Scores followers with no verdict yet (and re-scores engagers who have since followed). */
export async function scoreFollowers(owner: string, business: Business, mode: "live" | "synthetic", limit = 1000) {
  const scorer = activeScorer();
  const rows = await followersToScore(owner, business.id, mode, limit);
  if (!rows.length) return { scored: 0, costUsd: 0 };
  if (mode === "live") await assertWithinBudget(estimateScoringCost(rows.length));
  const examples = await feedbackExamples(business.id);
  const trails = await trailFor(owner, "", rows.map((r) => r.account_id));
  const { scored, costUsd } = await scoreRows(rows, { business, owner, scorer, examples, trails });
  return { scored, costUsd };
}

/** Context line for people found following a competitor rather than engaging with a post. */
export function competitorFollowContext(username: string, company: string | null) {
  return `Context: these people follow @${username}${company ? ` (${company})` : ""}, a competitor or adjacent brand the founder tracks; they were not found on the founder's own posts. Following a competitor shows interest in the category, a weaker signal than engaging with a post, so judge each mainly on their profile: a clearly fitting buyer is a good lead, a thin profile is at most "maybe". People who work for that competitor, bots and fans with no business role are "not". Their "history" (if any) is about the founder's own posts.`;
}

/** Followers of one of $1's competitors ($5) with no verdict yet for business $2, from data source $3, at most $4. */
const COMPETITOR_FOLLOWER_ROWS = `SELECT a.id AS account_id, a.username, a.name, a.bio, a.website, a.followers, a.verified, a.protected, a.source,
    COALESCE(string_agg(DISTINCT e.type, ','), '') AS types,
    string_agg(DISTINCT e.content, E'\\n---\\n') AS wrote
  FROM competitor_follows cf JOIN competitors c ON c.id = cf.competitor_id AND c.owner_id = $1
  JOIN accounts a ON a.id = cf.account_id
  LEFT JOIN (engagements e JOIN posts p ON p.id = e.post_id AND p.owner_id = $1) ON e.account_id = a.id
  LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
  WHERE cf.competitor_id = $5 AND ($3::text IS NULL OR a.source = $3) AND a.protected = 0 AND s.account_id IS NULL
    AND NOT ${REMOVED_SQL("a.id", "$1")}
  GROUP BY a.id, cf.first_seen_at ORDER BY cf.first_seen_at DESC LIMIT $4`;

export async function competitorFollowersToScore(owner: string, businessId: number, mode: "live" | "synthetic", competitorId: number, limit = 1000) {
  return q<Row>(COMPETITOR_FOLLOWER_ROWS, [owner, businessId, mode, limit, competitorId]);
}

/** Scores a competitor's followers who have no verdict yet, told they were found following that competitor. */
export async function scoreCompetitorFollowers(
  owner: string,
  business: Business,
  mode: "live" | "synthetic",
  competitorId: number,
  opts: { onProgress?: (done: number, total: number) => Promise<void> } = {},
) {
  const comp = await one<{ username: string; company: string | null }>("SELECT username, company FROM competitors WHERE id = $1 AND owner_id = $2", [
    competitorId,
    owner,
  ]);
  if (!comp) return { scored: 0, costUsd: 0 };
  const scorer = activeScorer();
  const rows = await competitorFollowersToScore(owner, business.id, mode, competitorId);
  if (!rows.length) return { scored: 0, costUsd: 0 };
  if (mode === "live") await assertWithinBudget(estimateScoringCost(rows.length));
  await opts.onProgress?.(0, rows.length);
  const examples = await feedbackExamples(business.id);
  const trails = await trailFor(owner, "", rows.map((r) => r.account_id));
  const onBatch = opts.onProgress && ((done: number) => opts.onProgress!(done, rows.length));
  const { scored, costUsd } = await scoreRows(rows, {
    business,
    owner,
    scorer,
    examples,
    trails,
    context: competitorFollowContext(comp.username, comp.company),
    onBatch,
  });
  return { scored, costUsd };
}

/** The person's correction. Pass null to clear it. */
export async function setUserVerdict(accountId: string, businessId: number, verdict: Verdict | null) {
  await q(
    `UPDATE ai_scores SET user_verdict = $3, feedback_at = CASE WHEN $3::text IS NULL THEN NULL ELSE ${SQL_NOW} END
     WHERE account_id = $1 AND business_id = $2`,
    [accountId, businessId, verdict],
  );
}

/** Verdict counts for one post. Removed leads are left out of every count and returned separately. */
export async function scoreSummary(postId: string, businessId: number) {
  const r = await one<{ qualified: number; maybe: number; not: number; unscored: number; returning: number; removed: number }>(
    `WITH trail AS (${TRAIL_SQL("(SELECT owner_id FROM posts WHERE id = $1)")})
     SELECT
       COUNT(DISTINCT a.id) FILTER (WHERE COALESCE(s.user_verdict, s.verdict) = 'qualified')::int AS qualified,
       COUNT(DISTINCT a.id) FILTER (WHERE COALESCE(s.user_verdict, s.verdict) = 'maybe')::int AS maybe,
       COUNT(DISTINCT a.id) FILTER (WHERE COALESCE(s.user_verdict, s.verdict) = 'not')::int AS not,
       COUNT(DISTINCT a.id) FILTER (WHERE s.account_id IS NULL AND a.protected = 0)::int AS unscored,
       COUNT(DISTINCT a.id) FILTER (WHERE s.account_id IS NOT NULL AND a.protected = 0 AND ${NEEDS_SCORE})::int AS returning,
       (SELECT COUNT(DISTINCT e2.account_id)::int FROM engagements e2 JOIN posts p2 ON p2.id = e2.post_id
         WHERE e2.post_id = $1 AND ${REMOVED_SQL("e2.account_id", "p2.owner_id")}) AS removed
     FROM engagements e JOIN accounts a ON a.id = e.account_id
     JOIN posts p ON p.id = e.post_id
     LEFT JOIN ai_scores s ON s.account_id = a.id AND s.business_id = $2
     LEFT JOIN trail t ON t.account_id = a.id
     WHERE e.post_id = $1 AND NOT ${REMOVED_SQL("a.id", "p.owner_id")}`,
    [postId, businessId],
  );
  return r ?? { qualified: 0, maybe: 0, not: 0, unscored: 0, returning: 0, removed: 0 };
}
