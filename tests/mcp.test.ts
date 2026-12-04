/**
 * MCP OAuth server: client registration, PKCE codes, token rotation and revocation.
 * Uses an in-memory database; never calls the network (CIMD fetches are not exercised here).
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

delete process.env.DATABASE_URL;
process.env.PGLITE_DIR = "memory://";
process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString("base64");

const ORIGIN = "https://app.example";
let o: typeof import("../src/lib/mcp/oauth");
let db: typeof import("../src/lib/db");

before(async () => {
  o = await import("../src/lib/mcp/oauth");
  db = await import("../src/lib/db");
  await db.q("INSERT INTO users (id, username) VALUES ('u1', 'me'), ('u2', 'blocked_one')");
  await db.q("UPDATE users SET blocked = 1 WHERE id = 'u2'");
});

const pkce = () => {
  const verifier = crypto.randomBytes(32).toString("base64url");
  return { verifier, challenge: crypto.createHash("sha256").update(verifier).digest("base64url") };
};

async function authorize(clientId: string, redirect: string, challenge: string, extra: Record<string, string> = {}) {
  const params = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state: "s", ...extra });
  return o.parseAuthorize(params, ORIGIN);
}

test("redirect and resource matching", () => {
  assert.ok(o.redirectMatches(["http://localhost/callback"], "http://localhost:51234/callback"), "loopback port may vary");
  assert.ok(!o.redirectMatches(["http://localhost/callback"], "http://localhost:51234/other"));
  assert.ok(!o.redirectMatches(["https://a.example/cb"], "https://a.example/cb2"));
  assert.ok(o.resourceMatches(`${ORIGIN}/api/mcp/`, ORIGIN));
  assert.ok(o.resourceMatches(ORIGIN, ORIGIN));
  assert.ok(!o.resourceMatches("https://other.example/api/mcp", ORIGIN));
});

test("registration rejects unsafe redirects and confidential clients", async () => {
  await assert.rejects(o.registerClient({ redirect_uris: ["http://evil.example/cb"] }), /redirect_uris/);
  await assert.rejects(o.registerClient({ redirect_uris: ["javascript:alert(1)"] }), /redirect_uris/);
  await assert.rejects(o.registerClient({ redirect_uris: ["https://a.example/cb"], token_endpoint_auth_method: "client_secret_basic" }), /public/);
  const c = await o.registerClient({ client_name: "Cursor", redirect_uris: ["cursor://anysphere.cursor-mcp/oauth/callback"] });
  assert.match(c.client_id, /^mcp_/);
});

test("full flow: code with PKCE, single use, refresh rotation, revoke", async () => {
  const c = await o.registerClient({ client_name: "Agent", redirect_uris: ["http://127.0.0.1/cb"] });
  const { verifier, challenge } = pkce();
  const a = await authorize(c.client_id, "http://127.0.0.1:7777/cb", challenge, { resource: `${ORIGIN}/api/mcp` });
  assert.ok("ok" in a);
  const code = await o.issueCode("u1", (a as { ok: import("../src/lib/mcp/oauth").AuthorizeRequest }).ok);

  const grant = (p: Record<string, string>) => o.tokenGrant(new URLSearchParams(p), ORIGIN);
  await assert.rejects(grant({ grant_type: "authorization_code", code: "nope", code_verifier: verifier }), /invalid or expired/);
  const t = await grant({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: c.client_id, redirect_uri: "http://127.0.0.1:7777/cb" });
  await assert.rejects(grant({ grant_type: "authorization_code", code, code_verifier: verifier }), /invalid or expired/, "codes are single-use");

  const auth = await o.verifyAccessToken(t.access_token, ORIGIN);
  assert.equal(auth?.userId, "u1");
  assert.equal(await o.verifyAccessToken(t.access_token, "https://other.example"), null, "token is bound to this resource");
  assert.equal(await o.verifyAccessToken("xeia_bogus", ORIGIN), null);

  const t2 = await grant({ grant_type: "refresh_token", refresh_token: t.refresh_token });
  assert.equal(await o.verifyAccessToken(t.access_token, ORIGIN), null, "old access token stops after refresh");
  await assert.rejects(grant({ grant_type: "refresh_token", refresh_token: t.refresh_token }), /invalid or expired/, "refresh tokens rotate");
  assert.ok(await o.verifyAccessToken(t2.access_token, ORIGIN));

  assert.equal((await o.listConnectedApps("u1")).find((x) => x.client_id === c.client_id)?.client_name, "Agent");
  await o.disconnectApp("u1", c.client_id);
  assert.equal(await o.verifyAccessToken(t2.access_token, ORIGIN), null, "disconnect revokes everything");
});

test("wrong PKCE verifier and missing S256 fail; blocked users lose access", async () => {
  const c = await o.registerClient({ redirect_uris: ["https://a.example/cb"] });
  const { verifier, challenge } = pkce();
  const plain = await o.parseAuthorize(new URLSearchParams({ response_type: "code", client_id: c.client_id, redirect_uri: "https://a.example/cb", code_challenge: "x" }), ORIGIN);
  assert.ok("redirectError" in plain && plain.redirectError.searchParams.get("error") === "invalid_request");
  const bad = await authorize(c.client_id, "https://evil.example/cb", challenge);
  assert.ok("fatal" in bad, "unregistered redirect is never redirected to");

  const a = (await authorize(c.client_id, "https://a.example/cb", challenge)) as { ok: import("../src/lib/mcp/oauth").AuthorizeRequest };
  const code = await o.issueCode("u1", a.ok);
  await assert.rejects(o.tokenGrant(new URLSearchParams({ grant_type: "authorization_code", code, code_verifier: "wrong" }), ORIGIN), /PKCE/);

  const code2 = await o.issueCode("u2", a.ok);
  const t = await o.tokenGrant(new URLSearchParams({ grant_type: "authorization_code", code: code2, code_verifier: verifier }), ORIGIN);
  assert.equal(await o.verifyAccessToken(t.access_token, ORIGIN), null, "blocked users' tokens don't work");
  await assert.rejects(o.tokenGrant(new URLSearchParams({ grant_type: "refresh_token", refresh_token: t.refresh_token }), ORIGIN), /no longer has access/);
});
