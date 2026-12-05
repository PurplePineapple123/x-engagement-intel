/**
 * Core behaviour tests: run with `npm test`.
 * Uses a throwaway SQLite file and a mocked fetch; never touches the real X API.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

const SECRET = "test-client-secret";
delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.X_CLIENT_ID = "test-client-id";
process.env.X_CLIENT_SECRET = SECRET;
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");
process.env.APP_BUDGET_USD = "10";

type Mods = {
  webhook: typeof import("../src/lib/platforms/x/webhook");
  oauth: typeof import("../src/lib/platforms/x/oauth");
  map: typeof import("../src/lib/platforms/x/map");
  costs: typeof import("../src/lib/costs");
  data: typeof import("../src/lib/data");
  live: typeof import("../src/lib/platforms/x/live");
  db: typeof import("../src/lib/db");
  session: typeof import("../src/lib/session");
};
let m: Mods;

before(async () => {
  m = {
    webhook: await import("../src/lib/platforms/x/webhook"),
    oauth: await import("../src/lib/platforms/x/oauth"),
    map: await import("../src/lib/platforms/x/map"),
    costs: await import("../src/lib/costs"),
    data: await import("../src/lib/data"),
    live: await import("../src/lib/platforms/x/live"),
    db: await import("../src/lib/db"),
    session: await import("../src/lib/session"),
  };
  m.session.setUserForTests("42");
});

const count = async (sql: string) => (await m.db.one<{ n: number }>(sql))!.n;

const connect = async (userId = "42", username = "me", admin = true) => {
  await m.oauth.saveUser(
    { access_token: "at", refresh_token: "rt", expires_in: 7200, scope: "tweet.read users.read like.read offline.access", token_type: "bearer" },
    { id: userId, username, name: "Me", avatarUrl: null },
    admin,
  );
  m.session.setUserForTests(userId);
};

test("parsePostId accepts x.com, twitter.com and bare ids", () => {
  assert.equal(m.map.parsePostId("https://x.com/PhilipPages/status/1234567890123456789"), "1234567890123456789");
  assert.equal(m.map.parsePostId("twitter.com/a/status/55?s=20"), "55");
  assert.equal(m.map.parsePostId("1234"), "1234");
  assert.equal(m.map.parsePostId("https://example.com/status/1"), null);
});

test("long posts use the full note_tweet text, not the cut-off text", () => {
  const full = "A".repeat(300) + " https://t.co/abc";
  const text = m.map.cleanPostText({
    id: "1",
    text: "A".repeat(270) + "… https://t.co/xyz",
    entities: { urls: [{ url: "https://t.co/xyz", expanded_url: "https://x.com/u/status/1/photo/1", media_key: "3_1" }] },
    note_tweet: { text: full, entities: { urls: [{ url: "https://t.co/abc", expanded_url: "https://example.com" }] } },
  });
  assert.equal(text, "A".repeat(300) + " https://example.com");
});

test("CRC response is HMAC-SHA256(client secret, crc_token) base64 with sha256= prefix", () => {
  const token = "a".repeat(48);
  const expected = "sha256=" + crypto.createHmac("sha256", SECRET).update(token).digest("base64");
  assert.deepEqual(m.webhook.crcResponse(token), { response_token: expected });
  assert.equal(m.webhook.crcResponse("short"), null);
  assert.equal(m.webhook.crcResponse("a".repeat(47) + "!"), null);
});

test("webhook signature verification", () => {
  const body = JSON.stringify({ hello: "world" });
  const good = "sha256=" + crypto.createHmac("sha256", SECRET).update(body).digest("base64");
  assert.equal(m.webhook.verifySignature(body, good), true);
  assert.equal(m.webhook.verifySignature(body + " ", good), false);
  assert.equal(m.webhook.verifySignature(body, null), false);
});

test("OAuth state is single-use and the authorize URL uses PKCE S256", async () => {
  const url = new URL(await m.oauth.buildAuthorizeUrl());
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(url.searchParams.get("scope"), "tweet.read users.read like.read follows.read offline.access");
  const state = url.searchParams.get("state")!;
  assert.ok(await m.oauth.consumeState(state));
  assert.equal(await m.oauth.consumeState(state), null);
});

const likeEvent = (uuid: string, authorId = "42") => ({
  data: {
    event_uuid: uuid,
    event_type: "like.create",
    created_at: new Date().toISOString(),
    filter: { user_id: "42", direction: "inbound" },
    payload: { id: "l1", liking_user_id: "777", liked_tweet_id: "9001", liked_tweet_author_id: authorId },
    includes: {
      users: [{ id: "777", username: "liker", name: "Liker", description: "Founder of an app" }],
      tweets: [{ id: "9001", text: "my post", created_at: new Date().toISOString() }],
    },
  },
});

test("activity events: discarded when gate is off, stored once when on, duplicates ignored", async () => {
  await connect();
  process.env.X_ACTIVITY_API = "off";
  assert.equal(await m.webhook.handleActivityEvent(likeEvent("e1")), "discarded_gate_off");
  assert.equal(await count("SELECT COUNT(*)::int n FROM accounts WHERE id='x:777'"), 0);

  process.env.X_ACTIVITY_API = "on";
  const [a, b] = await Promise.all([m.webhook.handleActivityEvent(likeEvent("e2")), m.webhook.handleActivityEvent(likeEvent("e2"))]);
  assert.deepEqual([a, b].sort(), ["duplicate", "stored"]);
  assert.equal(await m.webhook.handleActivityEvent(likeEvent("e3", "someone-else")), "ignored");
  assert.equal(await count("SELECT COUNT(*)::int n FROM engagements WHERE post_id='x:9001'"), 1);
  const cost = (await m.db.one<{ c: number }>("SELECT SUM(est_cost_usd)::float8 c FROM api_calls WHERE endpoint='EVENT like.create'"))!.c;
  assert.ok(Math.abs(cost - 0.001) < 1e-9);
});

test("post.delete removes the post and orphaned profiles; oauth.revoke deletes tokens", async () => {
  assert.equal(await m.webhook.handleActivityEvent({ data: { event_uuid: "d1", event_type: "post.delete", payload: { id: "9001" } } }), "deleted");
  assert.equal(await count("SELECT COUNT(*)::int n FROM posts WHERE id='x:9001'"), 0);
  assert.equal(await count("SELECT COUNT(*)::int n FROM accounts WHERE id='x:777'"), 0);
  assert.equal(await m.webhook.handleActivityEvent({ data: { event_uuid: "r1", event_type: "oauth.revoke", payload: {} } }), "revoked");
  assert.equal(await m.oauth.getConnection(), null);
  process.env.X_ACTIVITY_API = "off";
});

test("budget guard refuses work that would exceed the remaining live budget", async () => {
  await assert.doesNotReject(m.costs.assertWithinBudget(9.99));
  await assert.rejects(m.costs.assertWithinBudget(10.01), m.costs.BudgetExceededError);
});

test("engagement estimate caps likers at 100 and drops replies on posts older than 7 days", () => {
  const old = m.costs.estimateEngagementImport({ likes: 635, reposts: 14, quotes: 3, replies: 22, createdAt: new Date(Date.now() - 12 * 864e5).toISOString() });
  assert.equal(old.lines[0].userReads, 100);
  assert.equal(old.lines[3].userReads, 0);
  assert.ok(Math.abs(old.total - (100 * 0.01 + 14 * 0.01 + 3 * 0.015)) < 1e-9);
});

test("live engagement is blocked by the gate, and when enabled makes exactly one liking_users call", async () => {
  await connect();
  const src = new m.live.LiveXSource();
  const post = { platformPostId: "5555", authorId: "42", text: "t", url: "u", createdAt: new Date(Date.now() - 864e5).toISOString(), impressions: 1, likes: 635, replies: 0, reposts: 0, quotes: 0 };
  process.env.X_LIVE_ENGAGEMENT = "off";
  await assert.rejects(src.engagement(post), m.live.GateError);

  process.env.X_LIVE_ENGAGEMENT = "on";
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    calls.push(String(url));
    const users = Array.from({ length: 100 }, (_, i) => ({ id: String(1000 + i), username: `u${i}`, public_metrics: { followers_count: i } }));
    return new Response(JSON.stringify({ data: users, meta: { result_count: 100, next_token: "MORE" } }), { status: 200 });
  }) as typeof fetch;
  try {
    const r = await src.engagement(post);
    assert.equal(calls.length, 1, "must not paginate past the 100-liker cap");
    assert.match(calls[0], /\/2\/tweets\/5555\/liking_users\?max_results=100&user\.fields=/);
    assert.equal(r.engaged.length, 100);
    const logged = (await m.db.one<{ user_reads: number }>("SELECT user_reads FROM api_calls WHERE endpoint LIKE '%liking_users' AND mode='live'"))!;
    assert.equal(logged.user_reads, 100);
  } finally {
    globalThis.fetch = realFetch;
    process.env.X_LIVE_ENGAGEMENT = "off";
  }
});

test("live rescan skips unchanged lists and the reply search leaves out the author", async () => {
  await connect();
  const src = new m.live.LiveXSource();
  const post = { platformPostId: "6666", authorId: "42", text: "t", url: "u", createdAt: new Date(Date.now() - 864e5).toISOString(), impressions: 1, likes: 10, replies: 3, reposts: 2, quotes: 0 };
  process.env.X_LIVE_ENGAGEMENT = "on";
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    calls.push(decodeURIComponent(String(url)));
    return new Response(JSON.stringify({ data: [], meta: { result_count: 0 } }), { status: 200 });
  }) as typeof fetch;
  try {
    await src.engagement(post, undefined, undefined, new Set(["like", "repost"] as const));
    assert.equal(calls.length, 1, "only the reply search runs");
    assert.match(calls[0], /search\/recent\?query=conversation_id:6666\+is:reply\+-from:42/);
  } finally {
    globalThis.fetch = realFetch;
    process.env.X_LIVE_ENGAGEMENT = "off";
  }
});

test("live post lookup refuses posts authored by other accounts", async () => {
  process.env.X_LIVE_OWN_READS = "on";
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(JSON.stringify({ data: { id: "1", text: "x", author_id: "999" } }), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(new m.live.LiveXSource().post("1"), /only analyses your own posts/);
  } finally {
    globalThis.fetch = realFetch;
    process.env.X_LIVE_OWN_READS = "off";
  }
});

test("synthetic flow: sync, import respects caps, review, economics", async () => {
  await m.oauth.forgetTokens("42");
  assert.equal(await m.data.dataMode(), "synthetic");
  await m.data.syncRecentPosts(20);
  const biz = await m.data.activeBusiness();
  assert.equal(biz.name, "Redux Payments");
  const n = await m.data.importEngagement("x:2000000000000000001");
  const post = (await m.data.getPost("x:2000000000000000001", biz.id))!;
  const cov = JSON.parse(post.coverage!);
  assert.ok(cov.like.accessible <= 100);
  assert.equal(cov.reply.accessible, 0, "12-day-old post: replies unreachable");
  assert.ok(n > 0);
  const rows = await m.data.audience({ businessId: biz.id, postId: post.id, mode: "synthetic" });
  assert.equal(rows.length, n);
  await m.data.setReview(rows[0].account_id, biz.id, { classification: "potential_customer" });
  await m.data.addOutcome(rows[0].account_id, biz.id, "conversation");
  const e = await m.data.economics(biz.id, "synthetic");
  const broad = e.total;
  assert.equal(broad.relevant, 1);
  assert.equal(broad.conversations, 1);
  assert.ok(broad.costPerRelevant! > 0);
  assert.ok(handlesAreSynthetic(rows.map((r) => r.username)));

  // Replies keep the id of the reply post so the UI can link straight to it.
  const profile = { platformUserId: "3999", username: "demo_replier", name: null, bio: null, website: null, avatarUrl: null, followers: 1, verified: false, protected: false };
  await m.data.storeEngagement(post.id, [{ type: "reply", profile, occurredAt: null, text: "Great point", refPostId: "4242" }], "synthetic", "synthetic");
  const replier = (await m.data.audience({ businessId: biz.id, postId: post.id, mode: "synthetic" })).find((r) => r.username === "demo_replier")!;
  assert.deepEqual(replier.writes, [{ type: "reply", text: "Great point", id: "4242", post: post.id }]);
});

function handlesAreSynthetic(h: string[]) {
  return h.every((x) => x.startsWith("demo_"));
}

test("AI scoring: scores unscored people once, records cost, and feeds corrections back as examples", async () => {
  const scoring = await import("../src/lib/scoring");
  const biz = await m.data.activeBusiness();
  const postId = "x:2000000000000000001";
  const calls: { people: number; examples: number }[] = [];
  scoring.setScorerForTests(async ({ people, examples }) => {
    calls.push({ people: people.length, examples: examples.length });
    return {
      model: "test-model",
      costUsd: 0.01,
      results: people.map((p, i) => ({
        ref: p.ref,
        verdict: i % 3 === 0 ? "qualified" : i % 3 === 1 ? "maybe" : "not",
        score: 90 - i,
        role: i % 3 === 0 ? "Founder" : null,
        company: null,
        reason: `test reason for @${p.username}`,
      })),
    };
  });
  try {
    const rows = await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" });
    const eligible = rows.filter((r) => !r.protected).length;
    const first = await scoring.scorePost(postId, biz);
    assert.equal(first.scored, eligible);
    assert.equal(calls.length, Math.ceil(eligible / 25), "batches of 25");
    assert.ok(calls.every((c) => c.examples === 0));

    const again = await scoring.scorePost(postId, biz);
    assert.equal(again.scored, 0, "already-scored people are not re-sent");

    const sum = await scoring.scoreSummary(postId, biz.id);
    assert.equal(sum.qualified + sum.maybe + sum.not, eligible);
    assert.equal(sum.unscored, 0);

    const scored = await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" });
    const top = scored[0];
    assert.equal(top.ai_verdict, "qualified");
    assert.match(top.ai_reason!, /test reason/);

    await scoring.setUserVerdict(top.account_id, biz.id, "not");
    assert.equal((await scoring.scoreSummary(postId, biz.id)).qualified, sum.qualified - 1);

    calls.length = 0;
    await scoring.scorePost(postId, biz, { rescore: true });
    assert.ok(calls.every((c) => c.examples === 1), "the correction is passed as an example");

    const aiCost = await count("SELECT COUNT(*)::int AS n FROM api_calls WHERE platform = 'anthropic'");
    assert.ok(aiCost > 0);
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("model comparison scores a sample with each model, saves nothing, and counts agreement", async () => {
  const scoring = await import("../src/lib/scoring");
  const biz = await m.data.activeBusiness();
  const me = await m.session.currentUser();
  const before = await count("SELECT COUNT(*)::int AS n FROM ai_scores WHERE model = 'cheap'");
  const seen: string[] = [];
  scoring.setScorerForTests(async ({ people, model }) => {
    seen.push(model ?? "default");
    return {
      model: model ?? "default",
      costUsd: 0,
      results: people.map((p) => ({ ref: p.ref, verdict: model === "cheap" ? "not" : "maybe", score: 10, role: null, company: null, reason: "r" })),
    };
  });
  try {
    const r = await scoring.compareModels(biz, me!.id, ["cheap", "other"], 30);
    assert.equal(r.runs.length, 2);
    assert.ok(seen.includes("cheap") && seen.includes("other"));
    assert.equal(r.runs[0].counts.not, r.runs[0].tested);
    assert.equal(r.runs[0].qualifiedKept, 0);
    assert.equal(await count("SELECT COUNT(*)::int AS n FROM ai_scores WHERE model = 'cheap'"), before, "dry run");
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("engagement trail: repeat engagers are totalled across posts and re-scored with their history", async () => {
  const scoring = await import("../src/lib/scoring");
  const biz = await m.data.activeBusiness();
  const p2 = "x:2000000000000000002";
  const profile = { platformUserId: "3999", username: "demo_replier", name: null, bio: null, website: null, avatarUrl: null, followers: 1, verified: false, protected: false };
  const seen: { username: string; history?: unknown }[] = [];
  scoring.setScorerForTests(async ({ people }) => {
    seen.push(...people.map((p) => ({ username: p.username, history: p.history })));
    return { model: "test-model", costUsd: 0.001, results: people.map((p) => ({ ref: p.ref, verdict: "maybe" as const, score: 50, role: null, company: null, reason: "r" })) };
  });
  try {
    await m.data.importEngagement(p2);
    // demo_replier (scored on post 1 already) now also likes and quotes post 2.
    await m.data.storeEngagement(p2, [
      { type: "like", profile, occurredAt: null },
      { type: "quote", profile, occurredAt: "2026-12-01T10:00:00.000Z", text: "Stealing this", refPostId: "5151" },
    ], "synthetic", "synthetic");

    const before = await scoring.scoreSummary(p2, biz.id);
    assert.ok(before.returning >= 1, "people scored on post 1 who came back are flagged for a re-score");

    await scoring.scorePost(p2, biz);
    const mine = seen.find((s) => s.username === "demo_replier") as { history: { posts_engaged: number; replies: number; quotes: number; likes: number; earlier_writes: string[] } };
    assert.ok(mine, "already-scored person is re-sent because they engaged with another post");
    assert.equal(mine.history.posts_engaged, 2);
    assert.equal(mine.history.replies, 1);
    assert.equal(mine.history.quotes, 1);
    assert.equal(mine.history.likes, 1);
    assert.deepEqual(mine.history.earlier_writes, ["Great point"], "writes from other posts are included");
    assert.equal((await scoring.scoreSummary(p2, biz.id)).returning, 0);

    seen.length = 0;
    await scoring.scorePost(p2, biz);
    assert.equal(seen.length, 0, "no re-score until they engage again");

    const rows = await m.data.audience({ businessId: biz.id, postId: p2, mode: "synthetic" });
    const r = rows.find((x) => x.username === "demo_replier")!;
    assert.equal(r.trail_posts, 2);
    assert.equal(r.types.split(",").sort().join(","), "like,quote", "per-post engagement types stay scoped to the post");

    const person = (await m.data.getPerson("x:3999", biz.id))!;
    assert.equal(person.trail_posts, 2);
    assert.equal(person.events.length, 3);
    assert.equal(person.last_seen, "2026-12-01T10:00:00.000Z");

    // Another user's view: nothing.
    await connect("44", "other", false);
    try {
      assert.equal(await m.data.getPerson("x:3999", (await m.data.activeBusiness()).id), null);
    } finally {
      m.session.setUserForTests("42");
    }
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("ICP with AI: proposals drop no-ops, recalibration learns from overrules, preview saves nothing, re-score covers every post once", async () => {
  const scoring = await import("../src/lib/scoring");
  const icp = await import("../src/lib/icp-ai");
  const fieldsMod = await import("../src/lib/icp-fields");
  const biz = await m.data.activeBusiness();
  const owner = "42";
  const current = icp.fieldsOf(biz);

  const prompts: string[] = [];
  icp.setIcpAskerForTests(async ({ user }) => {
    prompts.push(user);
    return {
      model: "test-model",
      costUsd: 0.02,
      parsed: {
        summary: "Include B2B SaaS that bills subscriptions.",
        changes: [
          { field: "icp", value: `${current.icp} B2B SaaS companies that bill their own customers monthly also qualify.`, why: "Rivo-style buyers" },
          { field: "industries", value: `${current.industries}\nB2B SaaS with recurring billing`, why: "new segment" },
          { field: "buyer_roles", value: current.buyer_roles, why: "unchanged" },
        ],
      },
    };
  });
  const seen: { business: string | null; examples: number; people: string[] }[] = [];
  scoring.setScorerForTests(async ({ business, people, examples }) => {
    seen.push({ business: business.icp, examples: examples.length, people: people.map((p) => p.username) });
    return { model: "test-model", costUsd: 0.001, results: people.map((p) => ({ ref: p.ref, verdict: "qualified" as const, score: 80, role: null, company: null, reason: "fits" })) };
  });
  try {
    const edit = await icp.proposeEdit(biz, current, "include B2B SaaS on Stripe");
    assert.deepEqual(edit.changes.map((c) => c.field), ["icp", "industries"], "unchanged fields are dropped");
    assert.match(prompts[0], /include B2B SaaS on Stripe/);
    await assert.rejects(icp.proposeEdit(biz, current, "  "), /Describe the change/);

    // Draft from website: reads the site (plain fetch when enrichment is off) and hands it to the AI.
    const enrichment = await import("../src/lib/enrichment");
    const fetched: string[] = [];
    enrichment.setEnrichmentProvidersForTests({
      crawl: async () => { throw new Error("no crawl"); },
      judge: async () => { throw new Error("unused"); },
      posts: async () => [],
      email: async () => ({ email: null, score: null, status: null, charged: false }),
      fetchPage: async (url) => (fetched.push(url), { markdown: "Acme recovers failed card payments for subscription apps.", finalUrl: url, title: "Acme" }),
    });
    try {
      await icp.proposeFromWebsite({ name: "Acme", website: "acme.com" }, current);
      assert.deepEqual(fetched, ["https://acme.com"]);
      assert.match(prompts.at(-1)!, /Acme recovers failed card payments/);
      await assert.rejects(icp.proposeFromWebsite({ name: "Acme", website: null }, current), /Add the company website/);
    } finally {
      enrichment.setEnrichmentProvidersForTests(null);
    }

    // Recalibration: the first scoring test overruled one person ("not"); make one more agree.
    const stats = await scoring.icpStats(biz.id, owner);
    assert.ok(stats.scored > 0 && stats.reviewed >= 1);
    await icp.proposeRecalibration(biz, owner, current);
    assert.match(prompts.at(-1)!, /overruled the AI on these/);
    assert.match(prompts.at(-1)!, /"founder_said":"not"/);

    // Preview: scores without examples, compares, saves nothing.
    const snapshot = await m.db.q("SELECT account_id, verdict FROM ai_scores WHERE business_id = $1 ORDER BY account_id", [biz.id]);
    const draft = { ...biz, icp: "DRAFT ICP" };
    const pv = await scoring.previewIcp(draft, owner);
    assert.ok(seen.every((s) => s.business === "DRAFT ICP" && s.examples === 0), "preview judges the draft ICP alone");
    assert.equal(pv.tested, stats.previewPeople);
    assert.ok(pv.reviewed >= 1);
    assert.ok(pv.flips.length > 0);
    assert.ok(pv.flips.every((f) => f.after === "qualified" && ["maybe", "not"].includes(f.before)), "flips carry the stored verdict");
    const notQualified = await count(`SELECT COUNT(*)::int AS n FROM ai_scores WHERE business_id = ${biz.id} AND verdict <> 'qualified'`);
    assert.equal(pv.flips.length, Math.min(notQualified, pv.tested));
    assert.deepEqual(await m.db.q("SELECT account_id, verdict FROM ai_scores WHERE business_id = $1 ORDER BY account_id", [biz.id]), snapshot, "preview saved nothing");

    // Re-score everyone across posts, each person once.
    seen.length = 0;
    const r = await scoring.rescoreBusiness(biz, owner);
    assert.equal(r.scored, stats.scored);
    const sent = seen.flatMap((s) => s.people);
    assert.equal(sent.length, new Set(sent).size, "a person on two posts is scored once");
    assert.ok(sent.includes("demo_replier"));
    assert.equal(await count(`SELECT COUNT(*)::int AS n FROM ai_scores WHERE business_id = ${biz.id} AND verdict <> 'qualified'`), 0);
  } finally {
    icp.setIcpAskerForTests(null);
    scoring.setScorerForTests(null);
  }

  // The diff shown in the form.
  const d = fieldsMod.diff("a b c", "a x c", false);
  assert.deepEqual(d.filter((p) => p.kind !== "same").map((p) => `${p.kind}:${p.text}`), ["del:b", "add:x"]);
  const l = fieldsMod.diff("one\ntwo", "one\nthree", true);
  assert.deepEqual(l.map((p) => p.kind), ["same", "del", "add"]);
});

test("removed leads: hidden everywhere, skipped by AI scoring, flagged when they reply again, restorable", async () => {
  const scoring = await import("../src/lib/scoring");
  const biz = await m.data.activeBusiness();
  const postId = "x:2000000000000000001";
  const sent: string[] = [];
  scoring.setScorerForTests(async ({ people }) => {
    sent.push(...people.map((p) => p.username));
    return { model: "test-model", costUsd: 0.001, results: people.map((p) => ({ ref: p.ref, verdict: "not" as const, score: 5, role: null, company: null, reason: "r" })) };
  });
  try {
    const before = await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" });
    const sumBefore = await scoring.scoreSummary(postId, biz.id);
    const victim = before.find((r) => !r.protected && r.username !== "demo_replier")!;
    assert.equal(await m.data.removeLeads([victim.account_id, victim.account_id, "x:nobody"]), 1, "only people on your posts, once");

    const after = await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" });
    assert.equal(after.length, before.length - 1);
    assert.ok(!after.some((r) => r.account_id === victim.account_id));
    const all = await m.data.audience({ businessId: biz.id, mode: "synthetic" });
    assert.ok(!all.some((r) => r.account_id === victim.account_id), "All leads hides them too");
    const removed = await m.data.audience({ businessId: biz.id, mode: "synthetic", removed: "only" });
    assert.deepEqual(removed.map((r) => r.account_id), [victim.account_id]);
    assert.ok(removed[0].removed_at);
    assert.equal(removed[0].reengaged, 0);

    const sum = await scoring.scoreSummary(postId, biz.id);
    assert.equal(sum.removed, 1);
    assert.equal(sum.qualified + sum.maybe + sum.not + sum.unscored, sumBefore.qualified + sumBefore.maybe + sumBefore.not + sumBefore.unscored - 1);

    await scoring.scorePost(postId, biz, { rescore: true });
    assert.ok(sent.length > 0);
    assert.ok(!sent.includes(victim.username), "removed leads are never sent to AI scoring");

    // They reply again after being removed: still hidden, but flagged as re-engaged.
    await m.db.q("UPDATE removed_leads SET removed_at = '2026-01-01T00:00:00Z' WHERE account_id = $1", [victim.account_id]);
    const profile = { platformUserId: victim.account_id.slice(2), username: victim.username, name: victim.name, bio: victim.bio, website: null, avatarUrl: null, followers: 1, verified: false, protected: false };
    await m.data.storeEngagement(postId, [{ type: "reply", profile, occurredAt: "2026-12-02T10:00:00.000Z", text: "Actually, tell me more" }], "synthetic", "synthetic");
    assert.ok(!(await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" })).some((r) => r.account_id === victim.account_id), "a rescan doesn't bring them back");
    assert.equal((await m.data.audience({ businessId: biz.id, mode: "synthetic", removed: "only" }))[0].reengaged, 1);
    assert.deepEqual(await m.data.removedSummary("synthetic"), { removed: 1, reengaged: 1, resurface: true });
    await m.data.setResurfaceRemoved(false);
    assert.equal((await m.data.removedSummary("synthetic")).reengaged, 0, "the re-engaged notice can be turned off");
    await m.data.setResurfaceRemoved(true);

    // Removal is per user.
    await connect("44", "other", false);
    try {
      assert.equal(await m.data.restoreLeads([victim.account_id]), 0, "another user can't restore (or see) your removals");
    } finally {
      m.session.setUserForTests("42");
    }

    assert.equal(await m.data.restoreLeads([victim.account_id]), 1);
    assert.equal((await m.data.audience({ businessId: biz.id, postId, mode: "synthetic" })).length, before.length);
    assert.equal((await m.data.removedSummary("synthetic")).removed, 0);
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("new leads: found after the last check are new, a rescan of the same people isn't, Mark all seen clears them", async () => {
  const biz = await m.data.activeBusiness();
  const post = "x:2000000000000000001";
  const db = m.db;
  // Pretend everything so far was found two days ago and checked yesterday.
  await db.q("UPDATE engagements SET found_at = '2026-01-01T00:00:00Z'");
  await m.data.markLeadsSeen("2026-01-02T00:00:00Z");
  assert.equal(await m.data.leadsSeenAt(), "2026-01-02T00:00:00Z");
  assert.equal(await m.data.newLeadCount("2026-01-02T00:00:00Z", "synthetic"), 0);

  const fresh = { platformUserId: "3777", username: "demo_newcomer", name: null, bio: null, website: null, avatarUrl: null, followers: 5, verified: false, protected: false };
  const known = { platformUserId: "3999", username: "demo_replier", name: null, bio: null, website: null, avatarUrl: null, followers: 1, verified: false, protected: false };
  await m.data.storeEngagement(post, [{ type: "like", profile: fresh, occurredAt: null }], "synthetic", "synthetic");
  // Rescan re-stores an existing engagement: it must keep its original found_at.
  await m.data.storeEngagement(post, [{ type: "reply", profile: known, occurredAt: null, text: "Great point", refPostId: "4242" }], "synthetic", "synthetic");
  const seen = await m.data.leadsSeenAt();
  assert.equal(await m.data.newLeadCount(seen, "synthetic"), 1);
  const rows = await m.data.audience({ businessId: biz.id, mode: "synthetic" });
  const n = rows.find((r) => r.username === "demo_newcomer")!;
  const k = rows.find((r) => r.username === "demo_replier")!;
  assert.ok(n.found_at! > seen && n.last_found_at! > seen);
  assert.equal(k.last_found_at, "2026-01-01T00:00:00Z", "a rescan doesn't make a known engagement new");

  // Marking seen at an earlier page-load time keeps anything found after it new; future times are clamped.
  await m.data.markLeadsSeen("2026-01-03T00:00:00Z");
  assert.equal(await m.data.newLeadCount(await m.data.leadsSeenAt(), "synthetic"), 1);
  await m.data.markLeadsSeen("2001-01-01T00:00:00Z");
  assert.equal(await m.data.leadsSeenAt(), "2026-01-03T00:00:00Z", "never moves backwards");
  await m.data.markLeadsSeen("2999-01-01T00:00:00Z");
  assert.ok((await m.data.leadsSeenAt()) < "2999");
  assert.equal(await m.data.newLeadCount(await m.data.leadsSeenAt(), "synthetic"), 0);

  // A new follower counts too; people from the first follower check (baseline) don't.
  await db.q("INSERT INTO follows (owner_id, account_id, first_seen_at, baseline) VALUES ('42', $1, '2998-01-01T00:00:00Z', 1)", [k.account_id]);
  assert.equal(await m.data.newLeadCount(await m.data.leadsSeenAt(), "synthetic"), 0);
  // Someone you already had who now follows you is "engaged again", not New.
  await db.q("UPDATE follows SET baseline = 0 WHERE owner_id = '42' AND account_id = $1", [k.account_id]);
  assert.equal(await m.data.newLeadCount(await m.data.leadsSeenAt(), "synthetic"), 0, "a known person following you isn't new");
  const followed = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).find((r) => r.account_id === k.account_id)!;
  assert.equal(followed.last_found_at, "2998-01-01T00:00:00Z");
  assert.equal(followed.found_at, "2026-01-01T00:00:00Z", "first found stays at their first engagement");
  // A brand-new person who follows you is new.
  const stranger = (await db.q<{ id: string }>("INSERT INTO accounts (id, platform, platform_user_id, username, source) VALUES ('x:3888', 'x', '3888', 'demo_follower', 'synthetic') RETURNING id"))[0];
  await db.q("INSERT INTO follows (owner_id, account_id, first_seen_at, baseline) VALUES ('42', $1, '2998-01-01T00:00:00Z', 0)", [stranger.id]);
  assert.equal(await m.data.newLeadCount(await m.data.leadsSeenAt(), "synthetic"), 1);
  await db.q("DELETE FROM follows WHERE owner_id = '42' AND account_id = $1", [stranger.id]);
  await db.q("DELETE FROM follows WHERE owner_id = '42' AND account_id = $1", [k.account_id]);
});

test("competitors: track an account, scan its post into labelled leads, keep own posts and trails separate", async () => {
  const scoring = await import("../src/lib/scoring");
  const biz = await m.data.activeBusiness();
  const ownBefore = (await m.data.listPosts(biz.id, "synthetic")).length;
  const added = await m.data.addCompetitor("https://x.com/EightSleep", "Eight Sleep");
  assert.equal(added.username, "eightsleep");
  assert.equal(added.posts, m.data.COMPETITOR_PAGE);
  await assert.rejects(m.data.addCompetitor("@eightsleep", null), /already track/);
  await assert.rejects(m.data.addCompetitor("@me", null), /your own account/);
  assert.equal((await m.data.listPosts(biz.id, "synthetic")).length, ownBefore, "competitor posts stay off the Posts page");

  const posts = await m.data.listCompetitorPosts(biz.id, { mode: "synthetic" });
  assert.equal(posts.length, m.data.COMPETITOR_PAGE);
  const post = posts.find((p) => p.replies > 0 && Date.now() - Date.parse(p.created_at) < 6 * 86_400_000) ?? posts[0];
  assert.match(post.id, /^cx:42:/);
  assert.equal(post.comp_username, "eightsleep");
  const est = m.data.previewEngagementImport(post, false);
  assert.equal(est.lines[0].userReads, 0, "likers left out of the estimate once X has shown it doesn't share them");

  const n = await m.data.importEngagement(post.id);
  assert.ok(n > 0);
  const scanned = (await m.data.getPost(post.id, biz.id))!;
  assert.ok(scanned.cost > 0, "scan costs are attributed to the competitor post");
  const rows = await m.data.audience({ businessId: biz.id, postId: post.id, mode: "synthetic" });
  assert.equal(rows.length, n);
  assert.ok(rows.every((r) => r.via === "eightsleep"));
  const fresh = rows.find((r) => r.trail_posts === 0)!;
  assert.ok(fresh, "a competitor-only engager has no trail on your posts");
  assert.equal((await m.data.getPerson(fresh.account_id, biz.id))!.events[0].comp_username, "eightsleep");
  assert.ok((await m.data.audience({ businessId: biz.id, mode: "synthetic" })).some((r) => r.account_id === fresh.account_id), "shows in All leads");

  let context: string | undefined;
  scoring.setScorerForTests(async ({ people, context: c }) => {
    context = c;
    return { model: "t", costUsd: 0, results: people.map((p) => ({ ref: p.ref, verdict: "maybe" as const, score: 50, role: null, company: null, reason: "r" })) };
  });
  try {
    await scoring.scorePost(post.id, biz);
    assert.match(context ?? "", /@eightsleep \(Eight Sleep\)/);
  } finally {
    scoring.setScorerForTests(null);
  }

  // Another user tracking the same account gets their own copies.
  await connect("44", "other", false);
  try {
    await m.data.addCompetitor("eightsleep", null);
    const theirs = await m.data.listCompetitorPosts((await m.data.activeBusiness()).id, { mode: "synthetic" });
    assert.ok(theirs.every((p) => p.id.startsWith("cx:44:") && !p.engagement_fetched_at));
  } finally {
    m.session.setUserForTests("42");
  }

  // Account search: known leads match for free; X search adds more and marks tracked ones.
  assert.equal(m.data.accountQuery("https://x.com/Eight_Sleep?s=1"), "Eight_Sleep");
  assert.equal(m.data.accountQuery("a"), "a");
  assert.deepEqual(await m.data.searchAccounts("e", { x: true }), { known: [], x: null }, "one letter searches nothing");
  const lead = rows[0];
  const calls = () => count(`SELECT COUNT(*)::int AS n FROM api_calls WHERE endpoint = 'GET /users/search'`);
  const before = await calls();
  const local = await m.data.searchAccounts(lead.username, { x: false });
  assert.ok(local.known.some((h) => h.username === lead.username && h.from === "lead"), JSON.stringify({ lead: lead.username, local }));
  assert.equal(local.x, null);
  assert.equal(await calls(), before, "known-only search makes no X call");
  const found = await m.data.searchAccounts("eightsleep", { x: true });
  assert.equal(await calls(), before + 1);
  assert.ok(found.x!.length > 0 && found.x!.length <= m.data.ACCOUNT_SEARCH_MAX);
  assert.ok(found.x!.find((h) => h.username === "eightsleep")!.tracked);

  await m.data.removeCompetitor(added.id);
  assert.equal((await m.data.listCompetitors(biz.id, "synthetic")).length, 0);
  assert.equal(await count(`SELECT COUNT(*)::int AS n FROM posts WHERE id LIKE 'cx:42:%'`), 0);
});

test("competitor posts: refresh marks only newly found posts as new, older pages aren't new, and the daily refresh runs from the cron", async () => {
  const biz = await m.data.activeBusiness();
  const added = await m.data.addCompetitor("@eightsleep", null);
  const list = () => m.data.listCompetitorPosts(biz.id, { mode: "synthetic" });
  assert.ok((await list()).length > 0);
  assert.ok((await list()).every((p) => !p.fresh), "the first load isn't 'new'");

  // A refresh that finds nothing new marks nothing.
  assert.deepEqual(await m.data.refreshCompetitorPosts(), { accounts: 1, fresh: 0 });
  assert.ok((await list()).every((p) => !p.fresh));

  // One post X returns that we hadn't seen: it's the only one marked new.
  const gone = (await list())[0];
  await m.db.q("DELETE FROM posts WHERE id = $1", [gone.id]);
  // Pin the earlier times so "first seen after the last refresh" can't tie within the same millisecond.
  await m.db.q("UPDATE posts SET first_seen_at = '2001-01-01T00:00:00Z' WHERE competitor_id = $1", [added.id]);
  await m.db.q("UPDATE competitors SET posts_synced_at = '2002-01-01T00:00:00Z' WHERE id = $1", [added.id]);
  assert.deepEqual(await m.data.refreshCompetitorPosts(), { accounts: 1, fresh: 1 });
  const after = await list();
  assert.deepEqual(after.filter((p) => p.fresh).map((p) => p.id), [gone.id]);

  // Daily refresh: on schedules the next run a day out; the cron runs it when due and moves it on.
  await m.data.setCompetitorPostsDaily(true);
  const s1 = await m.data.competitorPostsSchedule();
  assert.ok(s1.daily && s1.nextAt && Date.parse(s1.nextAt) > Date.now());
  assert.equal((await m.data.runDueCompetitorPostRefreshes()).length, 0, "not due yet");
  await m.db.q("UPDATE users SET comp_posts_next_at = '2000-01-01T00:00:00Z' WHERE id = '42'");
  const ran = await m.data.runDueCompetitorPostRefreshes();
  assert.equal(ran.length, 1);
  assert.ok(ran[0].ok, ran[0].note);
  assert.ok(Date.parse((await m.data.competitorPostsSchedule()).nextAt!) > Date.now());
  await m.data.setCompetitorPostsDaily(false);
  assert.deepEqual(await m.data.competitorPostsSchedule(), { daily: false, nextAt: null });
  await m.data.removeCompetitor(added.id);
});

test("competitor suggestions: AI list is checked on X, tracked for free, and tracked rivals' staff are excluded when scoring", async () => {
  const ca = await import("../src/lib/competitor-ai");
  const scoring = await import("../src/lib/scoring");
  assert.deepEqual(ca.parseFound('Some notes.\n```json\n{"competitors":[{"company":"A","accounts":[{"handle":"@a_hq"}]}]}\n```').competitors[0].accounts[0].handle, "@a_hq");
  assert.throws(() => ca.parseFound("no json here"), /couldn't be read/);

  const biz = await m.data.activeBusiness();
  ca.setCompetitorAskerForTests(async () => ({
    model: "t",
    costUsd: 0,
    found: {
      competitors: [
        { company: "Rival One", website: "rival.one", why: "same thing", accounts: [{ handle: "rivalone", role: "brand" }, { handle: "@me", role: "founder" }, { handle: "not a handle!", role: "founder" }] },
        { company: "Rival Two", accounts: [{ handle: "https://x.com/rivaltwo", role: "brand" }, { handle: "rivalone" }] },
      ],
    },
  }));
  try {
    const r = await ca.findCompetitors({ name: "Acme", website: "acme.com" });
    assert.deepEqual(r.suggestions.map((s) => s.username).sort(), ["rivalone", "rivaltwo"], "own handle, bad and repeated handles dropped");
    assert.ok(r.suggestions.every((s) => s.verified === 1 && !s.tracked));
    const calls = await count("SELECT COUNT(*)::int AS n FROM api_calls");
    const one = r.suggestions.find((s) => s.username === "rivalone")!;
    assert.equal(await ca.trackSuggestions([{ id: one.id, company: "Rival One Inc" }]), 1);
    assert.equal(await count("SELECT COUNT(*)::int AS n FROM api_calls"), calls, "tracking a suggestion makes no X call");
    const tracked = await m.data.listCompetitors(biz.id, "synthetic");
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].company, "Rival One Inc");
    assert.equal(tracked[0].posts, 0, "posts aren't loaded until asked");
    assert.ok((await ca.listSuggestions(biz.id, "synthetic")).find((s) => s.username === "rivalone")!.tracked);

    const added = await ca.addSuggestion("@third_rival", "Third");
    assert.ok(added.some((s) => s.username === "third_rival" && s.company === "Third"));
    await assert.rejects(ca.addSuggestion("@me", ""), /your own account/);

    let described = "";
    scoring.setScorerForTests(async ({ business, people }) => {
      described = (business.competitors ?? []).join(",");
      return { model: "t", costUsd: 0, results: people.map((p) => ({ ref: p.ref, verdict: "maybe" as const, score: 50, role: null, company: null, reason: "r" })) };
    });
    try {
      await scoring.scorePost("x:2000000000000000001", biz, { rescore: true });
      assert.match(described, /Rival One Inc/);
    } finally {
      scoring.setScorerForTests(null);
    }
    // Added from the search box with no company: it takes the AI suggestion's company; groups can be renamed or merged.
    const two = await m.data.addCompetitor("rivaltwo", null);
    const comps = () => m.data.listCompetitors(biz.id, "synthetic");
    assert.equal((await comps()).find((c) => c.id === two.id)!.company, "Rival Two");
    const plain = await m.data.addCompetitor("plain_rival", null);
    assert.equal((await comps()).find((c) => c.id === plain.id)!.company, null, "no guess: the group shows the account's name");
    await m.data.renameCompetitorGroup([plain.id], "Rival Two");
    assert.equal((await comps()).filter((c) => c.company === "Rival Two").length, 2, "renaming to another group's name merges them");
    await m.data.removeCompetitor(two.id);
    await m.data.removeCompetitor(plain.id);
    await m.data.removeCompetitor(tracked[0].id);
  } finally {
    ca.setCompetitorAskerForTests(null);
  }
});

test("AI scoring refuses to run when the gate is off and no test scorer is set", async () => {
  const scoring = await import("../src/lib/scoring");
  delete process.env.AI_SCORING;
  await assert.rejects(scoring.scorePost("x:2000000000000000001", await m.data.activeBusiness()), /AI scoring is off/);
});

test("session cookies: valid ones verify; tampered, foreign and expired ones don't", () => {
  const v = m.session.signSession("42");
  assert.equal(m.session.verifySession(v), "42");
  const [id, exp, sig] = v.split(".");
  assert.equal(m.session.verifySession(`${Buffer.from("43").toString("base64url")}.${exp}.${sig}`), null, "swapped user id");
  assert.equal(m.session.verifySession(`${id}.${Number(exp) + 1}.${sig}`), null, "extended expiry");
  assert.equal(m.session.verifySession(v, Number(exp) + 1), null, "expired");
  assert.equal(m.session.verifySession(undefined), null);
});

test("open sign-up: strangers get in with a small cap; blocked users are refused and lose their session", async () => {
  const who = (id: string, username: string) => ({ id, username, name: null, avatarUrl: null });
  assert.deepEqual(await m.oauth.maySignIn(who("600", "newcomer")), { ok: true, admin: false });
  await m.oauth.saveUser(null, who("600", "newcomer"), false);
  assert.equal((await m.session.loadUser("600"))?.budget_usd, 2, "new accounts start at NEW_USER_BUDGET_USD");
  await m.db.q("UPDATE users SET budget_usd = 7 WHERE id = '600'");
  await m.oauth.saveUser(null, who("600", "newcomer"), false);
  assert.equal((await m.session.loadUser("600"))?.budget_usd, 7, "signing in again keeps an admin-set cap");
  await m.db.q("UPDATE users SET blocked = 1 WHERE id = '600'");
  assert.deepEqual(await m.oauth.maySignIn(who("600", "newcomer")), { ok: false, admin: false, reason: "blocked" });
  assert.equal(await m.session.loadUser("600"), null, "a blocked user's session stops working");
});

test("global cap: live work is refused for everyone once all users together reach GLOBAL_BUDGET_USD", async () => {
  process.env.GLOBAL_BUDGET_USD = "1";
  try {
    await m.costs.recordCall({ platform: "x", mode: "live", endpoint: "test", usage: {}, costUsd: 0.9, ownerId: "someone-else" });
    const b = await m.costs.budget();
    assert.ok(b.remaining <= 0.1 + 1e-9 && b.globalBound);
    await assert.rejects(m.costs.assertWithinBudget(0.5), /overall spending limit|usage limit/);
  } finally {
    process.env.GLOBAL_BUDGET_USD = "50";
    await m.db.q("DELETE FROM api_calls WHERE owner_id = 'someone-else'");
  }
});

test("invite-only sign-in (OPEN_SIGNUP=off): strangers refused, invited handles and ADMIN_X_USERNAMES allowed", async () => {
  const who = (id: string, username: string) => ({ id, username, name: null, avatarUrl: null });
  process.env.OPEN_SIGNUP = "off";
  assert.deepEqual(await m.oauth.maySignIn(who("500", "stranger")), { ok: false, admin: false, reason: "not_invited" });
  await m.db.q("INSERT INTO invites (username) VALUES ('friend')");
  assert.deepEqual(await m.oauth.maySignIn(who("501", "Friend")), { ok: true, admin: false });
  process.env.ADMIN_X_USERNAMES = "@Boss";
  assert.deepEqual(await m.oauth.maySignIn(who("502", "boss")), { ok: true, admin: true });
  delete process.env.ADMIN_X_USERNAMES;
  assert.deepEqual(await m.oauth.maySignIn(who("42", "me")), { ok: true, admin: false }, "existing users can always sign back in");
  delete process.env.OPEN_SIGNUP;
});

test("users are isolated: posts, leads, business and spend are per user", async () => {
  const adminBiz = await m.data.activeBusiness();
  const adminPosts = await m.data.listPosts(adminBiz.id, "synthetic");
  assert.ok(adminPosts.length > 0);
  const adminSpend = (await m.costs.spend("synthetic")).total;
  assert.ok(adminSpend > 0);

  await connect("43", "friend", false);
  try {
    const biz = await m.data.activeBusiness();
    assert.equal(biz.name, "My business", "invited users start with a blank business");
    assert.notEqual(biz.id, adminBiz.id);
    assert.equal((await m.data.listPosts(biz.id, "synthetic")).length, 0);
    assert.equal((await m.data.audience({ businessId: biz.id, mode: "synthetic" })).length, 0);
    assert.equal(await m.data.getPost(adminPosts[0].id, biz.id), null);
    await assert.rejects(m.data.importEngagement(adminPosts[0].id), /Unknown post/);
    await assert.rejects(m.data.setActiveBusiness(adminBiz.id), /Unknown business/);
    assert.equal((await m.costs.spend("synthetic")).total, 0);
    assert.equal((await m.costs.budget()).spent, 0);
    await m.db.q("UPDATE users SET budget_usd = 2 WHERE id = '43'");
    await assert.rejects(m.costs.assertWithinBudget(2.5), m.costs.BudgetExceededError);
  } finally {
    m.session.setUserForTests("42");
  }
  assert.equal((await m.data.activeBusiness()).id, adminBiz.id);
});

test("enrichment waterfall: discard rules stop early, posts only checked when they can matter, email only when asked", async () => {
  const en = await import("../src/lib/enrichment");
  const biz = await m.data.activeBusiness();
  assert.match(biz.enrich_rules ?? "", /mobile app .*=> 8.5/, "Redux ships with starter rules");
  const leads = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).filter((r) => !r.protected);
  const calls: string[] = [];
  const page = { competitor: "We recover failed payments", app: "Our iOS app", nothing: "A blog" } as const;
  let kind: keyof typeof page = "competitor";
  en.setEnrichmentProvidersForTests({
    crawl: async (url) => (calls.push(`crawl ${url}`), { markdown: page[kind], finalUrl: "https://www.acme.com/", title: "Acme" }),
    judge: async ({ rules, page: text }) => (calls.push("judge"), {
      company_name: "Acme",
      summary: "Sells things.",
      rules: rules.map((r, i) => ({ n: i + 1, matched: (r.discard && /failed payments/.test(text)) || (/mobile app/i.test(r.when) && /app/.test(text)), evidence: null })),
      first_name: "Ada",
      last_name: "Lovelace",
      costUsd: 0.001,
      model: "test",
    }),
    posts: async () => (calls.push("posts"), ["We just moved our billing to Stripe"]),
    email: async ({ domain, first }) => (calls.push(`email ${first}@${domain}`), { email: "ada@acme.com", score: 91, status: "valid", charged: true }),
  });
  await m.db.q("UPDATE accounts SET website = 'acme.com' WHERE id = $1", [leads[0].account_id]);
  try {
    const d = await en.enrichLead(leads[0].account_id, biz, { testing: true });
    assert.equal(d.status, "discarded");
    assert.deepEqual(calls, ["crawl https://acme.com", "judge"], "no post or email lookups after a discard");

    calls.length = 0;
    kind = "app"; // 8.5 >= 8: passes on the website alone, so the post check is skipped
    const p = await en.enrichLead(leads[0].account_id, biz, { testing: true });
    assert.equal(p.status, "passed");
    assert.equal(p.domain, "acme.com");
    assert.equal(p.email, null, "Enrich doesn't buy the email: that's its own click");
    assert.equal(p.email_outcome, "not_asked");
    assert.deepEqual(calls, ["crawl https://acme.com", "judge"]);
    const withEmail = await en.findEmailFor(leads[0].account_id, biz, { testing: true });
    assert.equal(withEmail.email, "ada@acme.com");
    assert.equal(withEmail.email_outcome, "found");
    assert.deepEqual(calls, ["crawl https://acme.com", "judge", "email Ada@acme.com"], "no second company check");
    const again = await en.enrichLead(leads[0].account_id, biz, { testing: true });
    assert.equal(again.email, "ada@acme.com", "re-enriching keeps the email");
    const clear = () => m.db.q("DELETE FROM enrichments WHERE account_id = $1", [leads[0].account_id]);

    // Hunter can't guess the address: its domain search finds the person by name, else the company inbox.
    let domainList: { email: string; type: string; confidence: number; first_name: string | null; last_name: string | null; position: null }[] = [];
    en.setEnrichmentProvidersForTests({
      crawl: async () => ({ markdown: page.app, finalUrl: "https://www.acme.com/", title: "Acme" }),
      judge: async ({ rules }) => ({ company_name: "Acme", summary: "s", rules: rules.map((r, i) => ({ n: i + 1, matched: /mobile app/i.test(r.when), evidence: null })), first_name: "Ada", last_name: "Lovelace", costUsd: 0.001, model: "t" }),
      posts: async () => [],
      email: async () => ({ email: null, score: null, status: null, charged: false }),
      domainEmails: async () => ({ emails: domainList, charged: domainList.length > 0 }),
    });
    domainList = [];
    await clear();
    await en.enrichLead(leads[0].account_id, biz, { testing: true });
    const miss = await en.findEmailFor(leads[0].account_id, biz, { testing: true });
    assert.equal(miss.status, "passed");
    assert.equal(miss.email, null);
    assert.equal(miss.email_outcome, "not_found");
    assert.ok(miss.steps.some((st) => /no emails at acme\.com/i.test(st)), "says plainly that nothing was found at the domain");
    domainList = [
      { email: "info@acme.com", type: "generic", confidence: 80, first_name: null, last_name: null, position: null },
      { email: "hello@acme.com", type: "generic", confidence: 70, first_name: null, last_name: null, position: null },
      { email: "bob@acme.com", type: "personal", confidence: 90, first_name: "Bob", last_name: "Smith", position: null },
    ];
    const repeat = await en.findEmailFor(leads[0].account_id, biz, { testing: true });
    assert.equal(repeat.email, null, "a search that already ran to the end isn't run (or charged) again");
    await clear();
    const inbox = await en.findEmailFor(leads[0].account_id, biz, { testing: true });
    assert.equal(inbox.email, "hello@acme.com", "prefers hello@ over info@");
    assert.equal(inbox.email_kind, "inbox");
    domainList = [...domainList, { email: "ada.l@acme.com", type: "personal", confidence: 60, first_name: "Ada", last_name: "Lovelace", position: null }];
    await clear();
    const theirs = await en.findEmailFor(leads[0].account_id, biz, { testing: true }); // not enriched yet: company check first
    assert.equal(theirs.email, "ada.l@acme.com", "their own address beats the shared inbox");
    assert.equal(theirs.email_outcome, "found");
    en.setEnrichmentProvidersForTests({
      crawl: async (url) => (calls.push(`crawl ${url}`), { markdown: page[kind], finalUrl: "https://www.acme.com/", title: "Acme" }),
      judge: async ({ rules, page: text }) => (calls.push("judge"), {
        company_name: "Acme",
        summary: "Sells things.",
        rules: rules.map((r, i) => ({ n: i + 1, matched: (r.discard && /failed payments/.test(text)) || (/mobile app/i.test(r.when) && /app/.test(text)), evidence: null })),
        first_name: "Ada",
        last_name: "Lovelace",
        costUsd: 0.001,
        model: "test",
      }),
      posts: async () => (calls.push("posts"), []),
      email: async () => ({ email: null, score: null, status: null, charged: false }),
    });

    calls.length = 0;
    kind = "nothing"; // 0 + 3 bonus can't reach 8: posts skipped, stops below threshold
    await clear();
    const b = await en.enrichLead(leads[0].account_id, biz, { testing: true });
    assert.equal(b.status, "below_threshold");
    assert.equal(b.email_outcome, "not_asked");
    assert.ok(!calls.includes("posts") && !calls.some((c) => c.startsWith("email")));

    const row = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).find((r) => r.account_id === leads[0].account_id)!;
    assert.equal(JSON.parse(row.enrichment!).status, "below_threshold");

    // Site can't be read: Firecrawl retried on the www variant, then a plain fetch; the run carries on from the bio.
    calls.length = 0;
    const failing = {
      crawl: async (url: string) => {
        calls.push(`crawl ${url}`);
        throw new Error("Firecrawl 500: All scraping engines failed");
      },
      fetchPage: async () => {
        calls.push("fetch");
        throw new Error("HTTP 403");
      },
      judge: async () => (calls.push("judge"), { company_name: "Acme", summary: "s", rules: [], first_name: null, last_name: null, costUsd: 0.001, model: "t" }),
      posts: async () => [],
      email: async () => ({ email: null, score: null, status: null, charged: false }),
    };
    en.setEnrichmentProvidersForTests(failing);
    const f = await en.enrichLead(leads[0].account_id, biz, { testing: true });
    assert.notEqual(f.status, "error");
    assert.deepEqual(calls.slice(0, 4), ["crawl https://acme.com", "crawl https://www.acme.com/", "fetch", "judge"]);
    assert.match(f.site_error ?? "", /Firecrawl 500/);
    assert.ok(f.cost_usd < 0.005, "failed crawl not charged");
    assert.equal((await en.enrichProgress([leads[0].account_id], biz.id))[leads[0].account_id], "done");

    assert.equal(en.websiteFor({ website: null, bio: "Founder of getacme.io, ex-Stripe" }), "https://getacme.io");
    assert.deepEqual(en.parseRules("Has app => 8.5\nCompetitor => discard\n# note"), [
      { when: "Has app", points: 8.5, discard: false },
      { when: "Competitor", points: 0, discard: true },
    ]);
  } finally {
    en.setEnrichmentProvidersForTests(null);
  }
});

test("contact fields are separate clicks: LinkedIn free sources first, then People Data Labs; email and LinkedIn each on demand", async () => {
  const en = await import("../src/lib/enrichment");
  assert.equal(en.normalizeLinkedIn("linkedin.com/in/ada-l"), "https://www.linkedin.com/in/ada-l");
  assert.equal(en.normalizeLinkedIn("https://uk.linkedin.com/in/ada-l/"), "https://www.linkedin.com/in/ada-l");
  assert.equal(en.normalizeLinkedIn("ada-l"), "https://www.linkedin.com/in/ada-l", "Hunter can give a bare handle");
  assert.equal(en.normalizeLinkedIn("https://www.linkedin.com/company/acme"), null);
  assert.equal(en.linkedInIn("Founder. linkedin.com/in/ada-l and x"), "https://www.linkedin.com/in/ada-l");
  assert.equal(en.soleLinkedIn("team: linkedin.com/in/a linkedin.com/in/b"), null, "a team page could be anyone's");

  const biz = await m.data.activeBusiness();
  const leads = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).filter((r) => !r.protected);
  const id = leads[1].account_id;
  const pdl: string[] = [];
  let pdlUrl: string | null = "https://www.linkedin.com/in/ada-pdl";
  let hunterLi: string | null = null;
  let pageText = "Our iOS app";
  const base = {
    crawl: async () => ({ markdown: pageText, finalUrl: "https://www.acme.com/", title: "Acme" }),
    judge: async ({ rules, page }: { rules: { when: string }[]; page: string }) => ({ company_name: "Acme", summary: "s", rules: rules.map((r, i) => ({ n: i + 1, matched: /mobile app/i.test(r.when) && /app/.test(page), evidence: null })), first_name: "Ada", last_name: "Lovelace", costUsd: 0.001, model: "t" }),
    posts: async () => [],
    email: async () => ({ email: "ada@acme.com", score: 90, status: "valid", charged: true, linkedin: hunterLi }),
    linkedin: async (a: { username: string; name: string | null; domain: string | null }) => (pdl.push(`${a.username}|${a.name}|${a.domain}`), { url: pdlUrl, likelihood: 8, charged: Boolean(pdlUrl) }),
  };
  en.setEnrichmentProvidersForTests(base);
  await m.db.q("UPDATE accounts SET website = 'acme.com', bio = 'Building Acme' WHERE id = $1", [id]);
  const clear = () => m.db.q("DELETE FROM enrichments WHERE account_id = $1", [id]);
  try {
    // Enrich alone buys neither the email nor PDL.
    const a = await en.enrichLead(id, biz, { testing: true });
    assert.equal(a.status, "passed");
    assert.equal(a.email, null);
    assert.equal(a.linkedin_outcome, "not_asked");
    assert.equal(pdl.length, 0);

    // Find LinkedIn: PDL with their X handle, name and company domain.
    const li = await en.findLinkedInFor(id, biz, { testing: true });
    assert.equal(li.linkedin_url, "https://www.linkedin.com/in/ada-pdl");
    assert.equal(li.linkedin_source, "pdl");
    assert.equal(li.email, null, "only the field you clicked");
    assert.equal(pdl.length, 1);
    assert.match(pdl[0], /\|Ada Lovelace\|acme\.com$/);
    const re = await en.enrichLead(id, biz, { testing: true });
    assert.equal(re.linkedin_url, "https://www.linkedin.com/in/ada-pdl", "re-enrich keeps it");

    // Hunter returns it with the email: a later Find LinkedIn needs no PDL call.
    await clear();
    pdl.length = 0;
    hunterLi = "ada-hunter";
    const h = await en.lookupFields(id, biz, ["email", "linkedin"], { testing: true });
    assert.equal(h.email, "ada@acme.com");
    assert.equal(h.linkedin_url, "https://www.linkedin.com/in/ada-hunter");
    assert.equal(h.linkedin_source, "hunter");
    assert.equal(pdl.length, 0);

    // Their own site links exactly one profile: Enrich fills it in for free.
    await clear();
    hunterLi = null;
    pageText = "Our iOS app. Founder: https://www.linkedin.com/in/ada-site";
    const s2 = await en.enrichLead(id, biz, { testing: true });
    assert.equal(s2.linkedin_url, "https://www.linkedin.com/in/ada-site");
    assert.equal(s2.linkedin_source, "profile");
    assert.equal(pdl.length, 0);

    // PDL has no match: nothing charged, says so.
    await clear();
    pageText = "Our iOS app";
    pdlUrl = null;
    const none = await en.findLinkedInFor(id, biz, { testing: true });
    assert.equal(none.linkedin_url ?? null, null);
    assert.equal(none.linkedin_outcome, "not_found");
    assert.ok(none.steps.some((st) => /no LinkedIn match/i.test(st)));

    // Below the pass score still works when you ask.
    await clear();
    pageText = "A blog";
    pdl.length = 0;
    pdlUrl = "https://www.linkedin.com/in/ada-pdl";
    const below = await en.enrichLead(id, biz, { testing: true });
    assert.equal(below.status, "below_threshold");
    assert.equal(pdl.length, 0);
    const found = await en.findLinkedInFor(id, biz, { testing: true });
    assert.equal(found.linkedin_url, "https://www.linkedin.com/in/ada-pdl");
    assert.equal(pdl.length, 1);
    assert.equal((await en.enrichProgress([id], biz.id))[id], "done");
    const row = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).find((r) => r.account_id === id)!;
    assert.equal(JSON.parse(row.enrichment!).linkedin_url, "https://www.linkedin.com/in/ada-pdl", "saved");
  } finally {
    en.setEnrichmentProvidersForTests(null);
  }
});

test("finding contacts: company site from a tagged account or the company name, root domains, inbox from the website", async () => {
  const en = await import("../src/lib/enrichment");
  assert.equal(en.rootDomain("go.synthesys.app"), "synthesys.app");
  assert.equal(en.rootDomain("shop.acme.co.uk"), "acme.co.uk");
  assert.equal(en.rootDomain("www.acme.com"), "acme.com");
  // Cloudflare hides addresses as data-cfemail: key 0x42 XOR "hi@acme.io"
  const cf = [..."hi@acme.io"].map((c) => (c.charCodeAt(0) ^ 0x42).toString(16).padStart(2, "0")).join("");
  assert.deepEqual(
    en.emailsInHtml(`<a href="mailto:Hello@Acme.io">x</a> logo@2x.png team&#64;acme.io <span data-cfemail="42${cf}"></span> you@example.com`).sort(),
    ["hello@acme.io", "hi@acme.io", "team@acme.io"],
  );

  const biz = await m.data.activeBusiness();
  const leads = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).filter((r) => !r.protected);
  const id = leads[2].account_id;
  const calls: string[] = [];
  let siteList: string[] = [];
  let hunterDomain: string | null = null;
  en.setEnrichmentProvidersForTests({
    crawl: async (url) => (calls.push(`crawl ${url}`), { markdown: "Our iOS app", finalUrl: url, title: "Orion" }),
    judge: async ({ rules }) => ({ company_name: null, summary: "s", rules: rules.map((r, i) => ({ n: i + 1, matched: /mobile app/i.test(r.when), evidence: null })), first_name: "Jon", last_name: null, costUsd: 0.001, model: "t" }),
    posts: async () => [],
    email: async () => (calls.push("finder"), { email: null, score: null, status: null, charged: false }),
    domainEmails: async (d) => (calls.push(`domain ${d}`), { emails: [], charged: false }),
    siteEmails: async (d) => (calls.push(`site ${d}`), { emails: siteList, costUsd: 0 }),
    xProfile: async (h) => (calls.push(`x @${h}`), h === "OrionSleep" ? { name: "Orion Sleep", bio: "Sleep better", website: "https://go.orionsleep.com" } : null),
    companyDomain: async (n) => (calls.push(`hunter co ${n}`), { domain: hunterDomain, charged: Boolean(hunterDomain) }),
  });
  try {
    // A founder whose bio tags the company: its X profile gives the site; the email uses the root domain.
    await m.db.q("UPDATE accounts SET website = NULL, bio = 'Founder & CTO @OrionSleep' WHERE id = $1", [id]);
    siteList = ["press@orionsleep.com", "hello@orionsleep.com", "someone@gmail.com"];
    const a = await en.findEmailFor(id, biz, { testing: true });
    assert.equal(a.website_source, "@OrionSleep's X profile");
    assert.equal(a.domain, "orionsleep.com");
    assert.ok(calls.includes("x @OrionSleep"));
    assert.ok(calls.includes("domain orionsleep.com"), "Hunter gets the root domain, not go.orionsleep.com");
    assert.equal(a.email, "hello@orionsleep.com", "falls back to the company inbox on their own site, hello@ before press@");
    assert.equal(a.email_kind, "inbox");
    assert.equal(a.email_outcome, "inbox");

    // No site anywhere, but the AI knows the company: another lead at it, else Hunter by name.
    await m.db.q("DELETE FROM enrichments WHERE account_id = $1", [id]);
    await m.db.q("UPDATE accounts SET bio = 'Building things' WHERE id = $1", [id]);
    await m.db.q(
      `INSERT INTO ai_scores (account_id, business_id, verdict, score, company, model) VALUES ($1, $2, 'maybe', 50, 'Blog2Video', 't')
       ON CONFLICT (account_id, business_id) DO UPDATE SET company = excluded.company`,
      [id, biz.id],
    );
    calls.length = 0;
    hunterDomain = "blog2video.ai";
    siteList = [];
    const b = await en.findEmailFor(id, biz, { testing: true });
    assert.equal(b.website_source, `Hunter's lookup of "Blog2Video"`);
    assert.equal(b.domain, "blog2video.ai");
    assert.equal(b.email, null);
    assert.equal(b.inbox_checked, true, "Hunter's list and the website were both checked");
    assert.ok(calls.includes("site blog2video.ai"));
    // Asked again: the search already ran to the end on this domain, so nothing is called or charged.
    calls.length = 0;
    const again = await en.findEmailFor(id, biz, { testing: true });
    assert.deepEqual(calls, [], "no second paid lookup");
    assert.equal(again.cost_usd, b.cost_usd);
    assert.ok(again.steps.some((st) => /already looked up/.test(st)));
    assert.equal(en.emailLookupDone({ ...again, domain: "newco.com" }), false, "a new company domain is worth one more lookup");

    // Nothing anywhere: says so, and the search is marked done so the button doesn't loop.
    await m.db.q("DELETE FROM enrichments WHERE account_id = $1", [id]);
    await m.db.q("DELETE FROM ai_scores WHERE account_id = $1", [id]);
    hunterDomain = null;
    const c = await en.enrichLead(id, biz, { testing: true });
    assert.equal(c.status, "no_website");
    assert.equal(c.domain_checked, true);
    assert.equal(c.email_outcome, "no_domain");
  } finally {
    en.setEnrichmentProvidersForTests(null);
  }
});

test("bio handles and websites: company @s are found, own handle and emails ignored", async () => {
  const web = await import("../src/lib/web");
  assert.deepEqual(web.bioHandles({ username: "me", bio: "Founder @Acme (prev @stripe). Ping @me or me@mail.com" }), ["Acme", "stripe"]);
  assert.deepEqual(web.bioHandles({ username: "x", bio: null }), []);
  assert.equal(web.websiteFor({ website: null, bio: "Building acme.io, DM me" }), "https://acme.io");
});

test("post text: entities decoded, media links dropped, other links expanded; media mapped from includes", async () => {
  const map = await import("../src/lib/platforms/x/map");
  const p = map.mapPost(
    {
      id: "1",
      text: "ecom &gt; tech &amp; more https://t.co/aaa https://t.co/pic",
      attachments: { media_keys: ["3_1", "7_2"] },
      entities: {
        urls: [
          { url: "https://t.co/aaa", expanded_url: "https://redux.co/blog" },
          { url: "https://t.co/pic", expanded_url: "https://x.com/me/status/1/photo/1", media_key: "3_1" },
        ],
      },
    },
    "me",
    [
      { media_key: "3_1", type: "photo", url: "https://pbs.twimg.com/media/a.jpg" },
      { media_key: "7_2", type: "video", preview_image_url: "https://pbs.twimg.com/thumb/b.jpg" },
    ],
  );
  assert.equal(p.text, "ecom > tech & more https://redux.co/blog");
  assert.deepEqual(p.media, [
    { type: "photo", url: "https://pbs.twimg.com/media/a.jpg" },
    { type: "video", url: "https://pbs.twimg.com/thumb/b.jpg" },
  ]);
});

test("X billing: expansions are charged, and a resource is charged once per UTC day", async () => {
  const client = await import("../src/lib/platforms/x/client");
  const day = new Date("2026-12-04T10:00:00Z");
  const body = {
    data: [{ id: "p1" }, { id: "p2" }],
    includes: { users: [{ id: "u1" }, { id: "u1" }, { id: "u2" }], media: [{ media_key: "3_1" }] },
  };
  const first = await client.billNew(body, "post", day);
  assert.deepEqual(first.usage, { userReads: 2, mediaReads: 1, postReads: 2 });
  assert.equal(first.dup, 0);
  assert.ok(Math.abs(m.costs.costOf(first.usage) - 0.035) < 1e-9);
  // Same resources again that day: nothing new to charge.
  const again = await client.billNew(body, "post", new Date("2026-12-04T23:59:00Z"));
  assert.deepEqual(again.usage, { userReads: 0, mediaReads: 0, postReads: 0 });
  assert.equal(again.dup, 5);
  // Next UTC day: charged again.
  const next = await client.billNew(body, "post", new Date("2026-12-05T00:01:00Z"));
  assert.equal(next.usage.userReads, 2);
  // Owned posts bill at the owned rate; a user list bills users.
  const owned = await client.billNew({ data: [{ id: "o1" }] }, "owned", day);
  assert.deepEqual(owned.usage, { userReads: 0, mediaReads: 0, ownedReads: 1 });
  const likers = await client.billNew({ data: [{ id: "u9" }] }, "user", day);
  assert.equal(likers.usage.userReads, 1);
});

test("reconciliation: balance drops vs the app's estimate, top-ups left out of totals", async () => {
  const balance = await import("../src/lib/platforms/x/balance");
  const ins = (total: number, est: number) =>
    m.db.q("INSERT INTO x_balance (total_usd, prepaid_usd, free_usd, est_x_usd, reason) VALUES ($1,$1,0,$2,'test')", [total, est]);
  await ins(10, 1.0);
  await ins(9.5, 1.45); // X charged 0.50, app estimated 0.45
  await ins(29.5, 1.45); // top-up of 20
  await ins(29.2, 1.75); // X charged 0.30, app estimated 0.30
  const r = await balance.reconciliation();
  assert.equal(r.windows.length, 3);
  assert.equal(r.windows[1].topUp, true);
  assert.ok(Math.abs(r.charged - 0.8) < 1e-9);
  assert.ok(Math.abs(r.estimated - 0.75) < 1e-9);
});

test("followers: first check is a capped baseline, later checks find new followers and stop early, and they're scored with the follow", async () => {
  await connect("77", "fol", false);
  const scoring = await import("../src/lib/scoring");
  const followers = await import("../src/lib/followers");
  const synthetic = await import("../src/lib/platforms/x/synthetic");
  synthetic.resetSyntheticFollowersForTests();
  const biz = await m.data.activeBusiness();
  const seen: { followed?: { on: string | null }; engagement: string[] }[] = [];
  scoring.setScorerForTests(async ({ people }) => {
    seen.push(...people);
    return { model: "test-model", costUsd: 0.001, results: people.map((p) => ({ ref: p.ref, verdict: "maybe", score: 50, role: null, company: null, reason: "r" })) };
  });
  try {
    const first = await followers.checkFollowers({ limit: 50 });
    assert.equal(first.first, true);
    assert.equal(first.read, 50, "first check reads only the newest N");
    assert.equal(first.newFollowers, 0, "people already following aren't 'new'");
    const base = await m.data.audience({ businessId: biz.id, mode: "synthetic", followersOnly: true });
    assert.equal(base.length, 50);
    assert.ok(base.every((r) => r.types.split(",").includes("follow") && r.follow_baseline === 1));

    // Scoring follows the check when a scorer is available; everyone sent knows they follow.
    const scored = seen.length;
    assert.ok(scored > 0 && seen.every((p) => p.followed && p.followed.on === null));

    const second = await followers.checkFollowers();
    assert.equal(second.newFollowers, 6, "six people followed since the last check");
    assert.equal(second.read, 20, "a quiet check reads one small page and stops at known followers");
    const fresh = (await m.data.audience({ businessId: biz.id, mode: "synthetic", followersOnly: true })).filter((r) => !r.follow_baseline);
    assert.equal(fresh.length, 6);
    assert.ok(seen.slice(scored).every((p) => p.followed?.on), "new followers are scored as new follows");

    const st = await followers.followerStatus(biz.id);
    assert.equal(st.newThisWeek, 6);
    assert.equal(st.total, 56);
    assert.equal(st.unscored, 0);

    // Followers who never engaged still show up in All leads and on their person page.
    const all = await m.data.audience({ businessId: biz.id, mode: "synthetic" });
    assert.ok(all.some((r) => r.account_id === fresh[0].account_id));
    const person = await m.data.getPerson(fresh[0].account_id, biz.id);
    assert.ok(person && person.followed_at && person.events.length === 0);

    // A follower who never engaged can be removed from leads, and restored.
    assert.equal(await m.data.removeLeads([fresh[0].account_id]), 1, "followers can be removed");
    assert.ok(!(await m.data.audience({ businessId: biz.id, mode: "synthetic", removed: "hide" })).some((r) => r.account_id === fresh[0].account_id));
    assert.equal(await m.data.removedLeadCount([fresh[0].account_id]), 1);
    assert.equal(await m.data.restoreLeads([fresh[0].account_id]), 1);
    assert.equal(await m.data.removedLeadCount([fresh[0].account_id]), 0);
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("followers: daily check is scheduled, runs from the cron and stops on budget errors", async () => {
  await connect("77", "fol", false);
  const followers = await import("../src/lib/followers");
  const next = await followers.setFollowerDaily(true);
  assert.ok(next);
  await m.db.q("UPDATE follower_sync SET next_at = $1 WHERE owner_id = '77'", [new Date(Date.now() - 1000).toISOString()]);
  const ran = await followers.runDueFollowerChecks();
  assert.equal(ran.length, 1);
  assert.ok(ran[0].ok);
  const row = await m.db.one<{ daily: number; next_at: string }>("SELECT daily, next_at FROM follower_sync WHERE owner_id = '77'");
  assert.equal(row!.daily, 1);
  assert.ok(new Date(row!.next_at).getTime() > Date.now() + 23 * 3_600_000, "next run is a day later");
  assert.equal((await followers.runDueFollowerChecks()).length, 0, "nothing else due");
  await followers.setFollowerDaily(false);
});

test("followers: a background run holds one slot per user, records progress, and keeps its error", async () => {
  await connect("77", "fol", false);
  const followers = await import("../src/lib/followers");
  assert.equal(await followers.claimFollowerRun("77"), true);
  assert.equal(await followers.claimFollowerRun("77"), false, "a second run waits for the first");
  assert.equal((await followers.followerRun("77")).running, true);
  const later = new Date(Date.now() + 11 * 60_000);
  assert.equal((await followers.followerRun("77", later)).running, false, "a run stuck past 10 minutes counts as dead");
  // The cron skips a user whose own check is running.
  await followers.setFollowerDaily(true);
  await m.db.q("UPDATE follower_sync SET next_at = $1 WHERE owner_id = '77'", [new Date(Date.now() - 1000).toISOString()]);
  assert.equal((await followers.runDueFollowerChecks()).length, 0);
  await followers.setFollowerDaily(false);

  await followers.runFollowerJob("77", "check");
  const done = await followers.followerRun("77");
  assert.equal(done.running, false);
  assert.equal(done.error, null);
  const row = await m.db.one<{ run_phase: string | null; run_done: number; last_at: string | null }>("SELECT run_phase, run_done, last_at FROM follower_sync WHERE owner_id = '77'");
  assert.ok(row!.last_at && row!.run_done > 0, "the check ran and reported how many it read");

  // A failure frees the slot and is kept for the panel.
  const scoring = await import("../src/lib/scoring");
  scoring.setScorerForTests(async () => {
    throw new Error("scorer down");
  });
  try {
    await m.db.q("DELETE FROM ai_scores WHERE account_id IN (SELECT account_id FROM follows WHERE owner_id = '77')");
    assert.equal(await followers.claimFollowerRun("77", "scoring"), true);
    await followers.runFollowerJob("77", "score");
    const failed = await followers.followerRun("77");
    assert.equal(failed.running, false);
    assert.match(failed.error ?? "", /scorer down/);
    assert.equal(await followers.claimFollowerRun("77"), true, "a new run can start after a failure");
    assert.equal((await followers.followerRun("77")).error, null, "starting again clears the old error");
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("live followers: need follows.read, use /users/{id}/followers, and bill owned reads for the app owner", async () => {
  await connect();
  process.env.X_LIVE_OWN_READS = "on";
  process.env.X_LIVE_ENGAGEMENT = "on";
  const src = new m.live.LiveXSource();
  const calls: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL) => {
    calls.push(String(url));
    const users = Array.from({ length: 20 }, (_, i) => ({ id: String(9000 + i), username: `f${i}` }));
    return new Response(JSON.stringify({ data: users, meta: { result_count: 20, next_token: "NEXTTOKEN1234567" } }), { status: 200 });
  }) as typeof fetch;
  try {
    await assert.rejects(src.followers(20), /follows\.read/, "old tokens without follows.read are refused before any call");
    assert.equal(calls.length, 0);
    await m.db.q("UPDATE users SET scopes = 'tweet.read users.read like.read follows.read offline.access' WHERE id = '42'");
    const page = await src.followers(20);
    assert.equal(page.profiles.length, 20);
    assert.equal(page.nextToken, "NEXTTOKEN1234567");
    assert.match(calls[0], /\/2\/users\/42\/followers\?max_results=20&user\.fields=/);
    const logged = (await m.db.one<{ owned_reads: number; user_reads: number }>(
      "SELECT owned_reads, user_reads FROM api_calls WHERE endpoint LIKE '%followers' AND mode='live' ORDER BY id DESC LIMIT 1",
    ))!;
    assert.deepEqual(logged, { owned_reads: 20, user_reads: 0 });
  } finally {
    globalThis.fetch = realFetch;
    process.env.X_LIVE_OWN_READS = "off";
    process.env.X_LIVE_ENGAGEMENT = "off";
  }
});

test("guided first run: new accounts start un-onboarded, draft the ICP from their site, sync and get a first post to scan", async () => {
  const ob = await import("../src/lib/onboarding");
  const icp = await import("../src/lib/icp-ai");
  const enrichment = await import("../src/lib/enrichment");
  await connect("77", "newbie", false);
  const prev = { ai: process.env.AI_SCORING, key: process.env.ANTHROPIC_API_KEY };
  process.env.AI_SCORING = "on";
  process.env.ANTHROPIC_API_KEY = "test";
  icp.setIcpAskerForTests(async () => ({
    model: "test-model",
    costUsd: 0.03,
    parsed: {
      summary: "Drafted from the site.",
      changes: [
        { field: "product_description", value: "Acme sells scheduling software to clinics.", why: "site" },
        { field: "icp", value: "Independent clinics with 2-50 staff.", why: "site" },
        { field: "industries", value: "Healthcare\nDental", why: "site" },
        { field: "enrich_rules", value: "Site mentions booking => 6", why: "site" },
      ],
    },
  }));
  enrichment.setEnrichmentProvidersForTests({
    crawl: async () => { throw new Error("no crawl"); },
    judge: async () => { throw new Error("unused"); },
    posts: async () => [],
    email: async () => ({ email: null, score: null, status: null, charged: false }),
    fetchPage: async (url) => ({ markdown: "Acme: scheduling for clinics.", finalUrl: url, title: "Acme" }),
  });
  try {
    assert.equal((await m.session.loadUser("77"))!.onboarded_at, null, "a brand-new account sees the first run");
    assert.equal(ob.nameFromWebsite("https://www.acme.com/about"), "Acme");
    await assert.rejects(ob.draftFromWebsite("", "not a site"), /doesn't look like a website/);

    const d = await ob.draftFromWebsite("", "acme.com");
    assert.equal(d.fields.icp, "Independent clinics with 2-50 staff.");
    assert.equal(d.costUsd, 0.03);
    let biz = await m.data.activeBusiness();
    assert.equal(biz.name, "Acme", "name comes from the domain when left blank");
    assert.equal(biz.website, "https://acme.com", "the website is stored before the AI runs");
    assert.equal(biz.icp, null, "the draft is not saved until reviewed");

    await ob.saveDraft("Acme Health", "acme.com", { ...d.fields, icp: "Clinics, edited by me." });
    biz = await m.data.activeBusiness();
    assert.equal(biz.name, "Acme Health");
    assert.equal(biz.icp, "Clinics, edited by me.");
    assert.deepEqual(biz.industries, ["Healthcare", "Dental"]);
    assert.equal(biz.enrich_threshold, 8, "drafted enrichment rules get a pass mark");

    // Sample posts share ids across accounts (the first test account owns them), so check suggestions there.
    m.session.setUserForTests("42");
    const s = await ob.firstSync();
    assert.ok(s.synced > 0 && s.total >= s.synced);
    assert.ok(s.posts.length > 0 && s.posts.length <= 3);
    assert.ok(s.posts.every((p) => p.likes + p.replies + p.reposts > 0), "only posts with engagement are suggested");
    assert.ok(s.posts[0].scanUsd > 0);
    // The example business is about subscription payments: an on-topic post beats a more-liked sunset photo.
    assert.ok(!/sunset/i.test(s.posts[0].text), "an off-topic post is not suggested first");
    const terms = ob.topicTerms(await m.data.activeBusiness());
    assert.ok(ob.topicRelevance(s.posts[0].text, terms) > 0);
    m.session.setUserForTests("77");
    const fieldnote = ob.topicTerms({ name: "Fieldnote", product_description: "Records customer calls for product teams.", icp: "Startups running user interviews.", industries: ["B2B SaaS"], buyer_roles: ["Product manager"], enrich_keywords: "discovery, interviews" });
    assert.equal(ob.topicRelevance("Austin sunsets never get old.", fieldnote), 0);
    assert.ok(ob.topicRelevance("What I learned from 40 user interviews and discovery calls", fieldnote) > 0.5);

    await ob.finishOnboarding();
    assert.ok((await m.session.loadUser("77"))!.onboarded_at);
  } finally {
    icp.setIcpAskerForTests(null);
    enrichment.setEnrichmentProvidersForTests(null);
    if (prev.ai === undefined) delete process.env.AI_SCORING;
    else process.env.AI_SCORING = prev.ai;
    if (prev.key === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prev.key;
    m.session.setUserForTests("42");
  }
});

test("background scan: claims once, streams progress per signal, ends with the post scanned", async () => {
  const scans = await import("../src/lib/scans");
  await m.oauth.forgetTokens("42");
  m.session.setUserForTests("42");
  await m.data.syncRecentPosts(20);
  const postId = "x:2000000000000000002";
  const owner = (await m.db.one<{ owner_id: string }>("SELECT owner_id FROM posts WHERE id = $1", [postId]))!.owner_id;
  assert.deepEqual(await scans.claimScan(postId, owner), { ok: true });
  assert.equal((await scans.claimScan(postId, owner)).ok, false, "one scan per post at a time");
  assert.equal((await scans.claimScan(postId, "someone-else")).ok, false, "only the owner can scan");
  const running = await scans.scanState(owner, postId);
  assert.equal(running.running, true);
  assert.equal(running.step, "like");

  const seen: string[] = [];
  const n = await m.data.importEngagement(postId, async (p) => void seen.push(`${p.step}:${p.found}`));
  assert.deepEqual([...new Set(seen.map((s) => s.split(":")[0]))], ["like", "repost", "quote", "reply"], "reports each signal in order");
  const lastFound = Number(seen.at(-1)!.split(":")[1]);
  assert.ok(lastFound > 0 && lastFound <= n, "found counts distinct people");

  await scans.runScan(postId);
  const done = await scans.scanState(owner, postId);
  assert.equal(done.running, false);
  assert.equal(done.error, null);
  assert.ok(done.found > 0 && done.finishedAt);
  assert.ok((await m.db.one<{ engagement_fetched_at: string | null }>("SELECT engagement_fetched_at FROM posts WHERE id = $1", [postId]))!.engagement_fetched_at);
  assert.equal((await scans.claimScan(postId, owner)).ok, true, "a finished scan can run again");
});

test("checking someone else's post gives each user their own copy, and the author keeps x:<id>", async () => {
  const scans = await import("../src/lib/scans");
  m.session.setUserForTests("42");
  await m.data.syncRecentPosts(20);
  const pid = "2000000000000000002";
  assert.equal((await m.db.one<{ owner_id: string }>("SELECT owner_id FROM posts WHERE id = $1", [`x:${pid}`]))!.owner_id, "42");
  await m.oauth.saveUser(null, { id: "88", username: "checker", name: "Checker", avatarUrl: null }, false);
  try {
    m.session.setUserForTests("88");
    const id = await m.data.addPostByUrl(`https://x.com/someone/status/${pid}`);
    assert.equal(id, `xu:88:${pid}`, "not the author: a copy of their own");
    assert.equal(await m.data.addPostByUrl(pid), id, "checking it again finds the same copy");
    assert.equal((await m.db.one<{ owner_id: string }>("SELECT owner_id FROM posts WHERE id = $1", [`x:${pid}`]))!.owner_id, "42", "the author's post is untouched");
    assert.deepEqual(await scans.claimScan(id, "88"), { ok: true }, "and they can scan their copy");
    await scans.runScan(id);
    assert.ok((await count(`SELECT COUNT(*)::int AS n FROM engagements WHERE post_id = 'xu:88:${pid}'`)) > 0, "engagement lands on their copy");
    m.session.setUserForTests("42");
    assert.equal(await m.data.addPostByUrl(pid), `x:${pid}`, "the author's own check finds their post");
  } finally {
    await m.db.q("DELETE FROM posts WHERE owner_id = '88'");
    await m.db.q("DELETE FROM users WHERE id = '88'");
    m.session.setUserForTests("42");
  }
});

test("competitor followers: start reads the newest N, later checks find new followers, stop early, respect the cap, and become leads via @handle", async () => {
  await connect("88", "cfw", false);
  const scoring = await import("../src/lib/scoring");
  const cf = await import("../src/lib/competitor-followers");
  const synthetic = await import("../src/lib/platforms/x/synthetic");
  synthetic.resetSyntheticFollowersForTests();
  const biz = await m.data.activeBusiness();
  const comp = await m.data.addCompetitor("@rivalhq", "Rival");
  const contexts: (string | undefined)[] = [];
  let sent = 0;
  scoring.setScorerForTests(async ({ people, context }) => {
    contexts.push(context);
    sent += people.length;
    return { model: "test-model", costUsd: 0.001, results: people.map((p) => ({ ref: p.ref, verdict: "qualified", score: 80, role: null, company: null, reason: "r" })) };
  });
  try {
    const before = await cf.competitorFollowerStatus(comp.id, biz.id);
    assert.equal(before.started, false);

    const first = await cf.checkCompetitorFollowers(comp.id, { start: 20 });
    assert.equal(first.first, true);
    assert.equal(first.read, 20, "starting reads only the newest N");
    assert.equal(first.newFollowers, 0);
    const visible = await count(
      `SELECT COUNT(*)::int AS n FROM competitor_follows cf JOIN accounts a ON a.id = cf.account_id WHERE cf.competitor_id = ${comp.id} AND a.protected = 0`,
    );
    assert.equal(sent, visible, "everyone read is scored, except protected accounts");
    assert.ok(contexts.every((c) => c?.includes("follow @rivalhq")), "scored with the follows-a-competitor context");

    const second = await cf.checkCompetitorFollowers(comp.id);
    assert.equal(second.newFollowers, 4, "four people followed since the last check");
    assert.equal(second.read, 20, "a quiet check reads one small page and stops at known followers");

    const st = await cf.competitorFollowerStatus(comp.id, biz.id);
    assert.equal(st.total, 24);
    assert.equal(st.newThisWeek, 4);
    assert.ok(st.newQualifiedThisWeek <= 4);
    assert.equal(st.unscored, 0);

    // They're leads, labelled with the competitor, and count as new leads.
    const leads = (await m.data.audience({ businessId: biz.id, mode: "synthetic" })).filter((r) => r.via?.split(",").includes("rivalhq"));
    assert.equal(leads.length, 24);
    const fresh = leads.filter((r) => r.found_at);
    assert.equal(fresh.length, 4, "only followers seen after tracking started count as found");
    assert.ok((await m.data.newLeadCount(new Date(Date.now() - 60_000).toISOString(), "synthetic")) >= 4);
    const person = await m.data.getPerson(fresh[0].account_id, biz.id);
    assert.ok(person && person.competitorFollows.length === 1 && person.competitorFollows[0].username === "rivalhq" && !person.competitorFollows[0].baseline);
    const listed = (await m.data.listCompetitors(biz.id, "synthetic")).find((c) => c.id === comp.id)!;
    assert.equal(listed.new_followers, 4);
    assert.ok(listed.qualified >= visible);

    // They can be removed like any lead.
    assert.equal(await m.data.removeLeads([fresh[0].account_id]), 1);
    await m.data.restoreLeads([fresh[0].account_id]);

    // The cap stops a burst: lower it to 1 and the check stops after one read.
    await cf.setCompetitorFollowerDaily(comp.id, false);
    await m.db.q("UPDATE competitors SET fw_cap = 1 WHERE id = $1", [comp.id]);
    const capped = await cf.checkCompetitorFollowers(comp.id);
    assert.equal(capped.read, 1);
    assert.equal(capped.capped, true);

    // The daily check runs from the cron and schedules the next one a day later.
    await cf.setCompetitorFollowerDaily(comp.id, true, 100);
    await m.db.q("UPDATE competitors SET fw_next_at = $1 WHERE id = $2", [new Date(Date.now() - 1000).toISOString(), comp.id]);
    const ran = await cf.runDueCompetitorFollowerChecks();
    assert.equal(ran.length, 1);
    assert.ok(ran[0].ok, ran[0].note);
    const row = await m.db.one<{ fw_daily: number; fw_next_at: string; fw_running_at: string | null }>(
      "SELECT fw_daily, fw_next_at, fw_running_at FROM competitors WHERE id = $1",
      [comp.id],
    );
    assert.equal(row!.fw_daily, 1);
    assert.equal(row!.fw_running_at, null);
    assert.ok(new Date(row!.fw_next_at).getTime() > Date.now() + 23 * 3_600_000);
    await cf.setCompetitorFollowerDaily(comp.id, false);

    // One background run at a time per competitor.
    assert.equal(await cf.claimCompetitorFollowerRun(comp.id, "88"), true);
    assert.equal(await cf.claimCompetitorFollowerRun(comp.id, "88"), false);
    await cf.runCompetitorFollowerJob(comp.id);
    assert.equal((await cf.competitorFollowerStatus(comp.id, biz.id)).running, false);

    // Estimates: a quiet daily check is one page of 20 reads at the follower rate.
    const est = cf.estimateCompetitorFollowers({ cap: 100, unit: 0.01, ai: false });
    assert.ok(Math.abs(est.typical - 0.2) < 1e-9);
    assert.ok(Math.abs(est.worst - 1) < 1e-9);
  } finally {
    scoring.setScorerForTests(null);
  }
});

test("auto-check new posts: on/off, picks up only posts after it was turned on, turns itself off outside live mode", async () => {
  const mon = await import("../src/lib/monitor");
  await mon.setOwnAuto("42", true, new Date("2026-06-01T00:00:00Z"));
  assert.equal((await mon.ownAutoSchedule("42")).on, true);
  // Turning it on again keeps the original start, so posts in between aren't skipped.
  await mon.setOwnAuto("42", true, new Date("2026-07-01T00:00:00Z"));
  const since = await m.db.one<{ s: string }>("SELECT own_auto_since AS s FROM users WHERE id = '42'");
  assert.equal(since?.s, "2026-06-01T00:00:00.000Z");
  // Tests run on sample data: the hourly check refuses and switches itself off with a note.
  const r = await mon.runDueOwnPostChecks();
  assert.equal(r.length, 1);
  assert.equal(r[0].ok, false);
  const s = await mon.ownAutoSchedule("42");
  assert.equal(s.on, false);
  assert.match(s.note ?? "", /Turned off: .*live/);
  await mon.setOwnAuto("42", false);
});

test("several businesses: new leads are scored for each one with an ICP, the list shows other fits, and a new business catches up", async () => {
  const scoring = await import("../src/lib/scoring");
  const brands = await import("../src/lib/brands");
  m.session.setUserForTests("42");
  const seen: string[] = [];
  scoring.setScorerForTests(async ({ business, people }) => {
    seen.push(...people.map(() => business.name));
    return {
      model: "test-model",
      costUsd: 0.001,
      // Redux likes nobody; the lead finder likes everyone.
      results: people.map((p) => ({ ref: p.ref, verdict: business.name === "Redux Payments" ? "not" : "qualified", score: 80, role: null, company: null, reason: `fit for ${business.name}` })),
    };
  });
  try {
    const redux = await m.data.activeBusiness();
    const empty = { website: null, product_description: null, industries: [], buyer_roles: [], secondary_relationships: [], exclusions: null, enrich_rules: null, enrich_threshold: null, enrich_keywords: null, enrich_keyword_points: null };
    const finderId = await m.data.saveBusiness({ ...empty, id: null, name: "Lead Finder", icp: "Founders who sell on X." });
    await m.data.saveBusiness({ ...empty, id: null, name: "No ICP yet", icp: null });
    assert.deepEqual((await brands.scoringBusinesses()).map((b) => b.name), ["Redux Payments", "Lead Finder"], "active first; a business with no ICP isn't scored");

    const postId = "x:2000000000000000001";
    const eligible = (await m.data.audience({ businessId: redux.id, postId, mode: "synthetic" })).filter((r) => !r.protected).length;
    const r = await brands.scorePostAllBrands(postId, { rescore: true });
    assert.equal(r.scored, eligible * 2);
    assert.equal(seen.filter((n) => n === "No ICP yet").length, 0);

    // On Redux's list, the lead finder's verdict rides along.
    const rows = (await m.data.audience({ businessId: redux.id, postId, mode: "synthetic" })).filter((x) => !x.protected);
    assert.ok(rows.every((x) => x.ai_verdict === "not"));
    assert.ok(rows.every((x) => x.other_fits?.length === 1 && x.other_fits[0].name === "Lead Finder" && x.other_fits[0].verdict === "qualified"));
    const sums = await brands.brandSummaries("42", "synthetic");
    assert.equal(sums.find((s) => s.id === finderId)?.qualified, eligible);
    assert.equal(sums.find((s) => s.name === "No ICP yet")?.scored, false);

    // Switching is instant: the lead finder's verdicts are already there.
    await m.data.setActiveBusiness(finderId);
    assert.ok((await m.data.audience({ businessId: finderId, postId, mode: "synthetic" })).filter((x) => !x.protected).every((x) => x.ai_verdict === "qualified"));

    // A business given an ICP later catches up on leads found before.
    const late = await m.data.saveBusiness({ ...empty, id: null, name: "Late brand", icp: "Anyone." });
    const lateBiz = (await m.data.listBusinesses()).find((b) => b.id === late)!;
    const before = await brands.catchUpState("42", lateBiz, "synthetic");
    assert.ok(before!.unscored >= eligible);
    assert.equal(await brands.claimCatchUp("42", late), true);
    assert.equal(await brands.claimCatchUp("42", late), false, "one run at a time");
    await brands.runCatchUp("42", late);
    const after = await brands.catchUpState("42", lateBiz, "synthetic");
    assert.equal(after?.unscored, 0);
    assert.equal(after?.running, false);
    assert.equal(after?.error, null);
  } finally {
    scoring.setScorerForTests(null);
    await m.data.setActiveBusiness((await m.data.listBusinesses())[0].id);
  }
});
