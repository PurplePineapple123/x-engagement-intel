import "server-only";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
import { one, q, tx } from "../db";
import { SQL_NOW } from "../schema";

/**
 * The OAuth 2.1 authorization server that lets AI clients (Claude, ChatGPT, Cursor, ...) read a person's data
 * over MCP (MCP spec 2026-07-28, backward compatible with 2025-era clients):
 * - Clients identify with a Client ID Metadata Document (an https client_id URL, preferred by the spec) or
 *   register with Dynamic Client Registration (RFC 7591, kept for older clients).
 * - Authorization code + PKCE (S256 only). Public clients, no client secrets.
 * - Tokens are opaque random strings bound to the MCP resource (RFC 8707). Only their SHA-256 is stored.
 * - The person signs in with X as usual, then approves the client on a consent page (/oauth/authorize).
 */

export const MCP_PATH = "/api/mcp";
export const SCOPE = "leads:read";
export const SCOPES = [SCOPE];
const ACCESS_TTL_S = 3600;
const REFRESH_TTL_S = 90 * 24 * 3600;
const CODE_TTL_S = 300;
const CIMD_TTL_MS = 24 * 3600 * 1000;

export class OAuthFail extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

// ---------- URLs and metadata ----------

/** The public origin, e.g. https://x-engagement-intel-redux5.vercel.app. APP_URL overrides the request's host. */
export function publicOrigin(req: Request): string {
  return originFromHeaders(req.headers, new URL(req.url));
}

export function originFromHeaders(h: Headers, url?: URL): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host") || url?.host;
  const local = /^(localhost|127\.0\.0\.1)(:|$)/.test(host ?? "");
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || url?.protocol.replace(":", "") || (local ? "http" : "https");
  return `${proto}://${host}`;
}

export const resourceUrl = (origin: string) => `${origin}${MCP_PATH}`;

export function authServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: SCOPES,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/ai`,
  };
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: resourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: SCOPES,
    bearer_methods_supported: ["header"],
    resource_name: "Engagement Intel",
    resource_documentation: `${origin}/ai`,
  };
}

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Max-Age": "86400",
};

export function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...extra },
  });
}

export const oauthError = (e: OAuthFail) => json({ error: e.code, error_description: e.message }, e.status);

// ---------- helpers ----------

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const randomToken = (prefix: string) => `${prefix}_${crypto.randomBytes(32).toString("base64url")}`;
const nowS = () => Math.floor(Date.now() / 1000);

/** Same resource, ignoring a trailing slash. The bare origin is accepted too (some clients send it). */
export function resourceMatches(requested: string | null | undefined, origin: string) {
  if (!requested) return true;
  const norm = (s: string) => s.replace(/#.*$/, "").replace(/\/+$/, "");
  const r = norm(requested);
  return r === norm(resourceUrl(origin)) || r === norm(origin);
}

function isLoopbackHost(host: string) {
  const h = host.replace(/^\[|\]$/g, "");
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

/** A redirect URI the client may register: https, http on loopback only, or a native app scheme (e.g. cursor://). */
function allowedRedirect(uri: string) {
  let u: URL;
  try {
    u = new URL(uri);
  } catch {
    return false;
  }
  if (u.hash) return false;
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:") return isLoopbackHost(u.hostname);
  return !["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"].includes(u.protocol);
}

/** Exact match, except loopback redirects may use any port (RFC 8252 §7.3). */
export function redirectMatches(registered: string[], requested: string) {
  if (registered.includes(requested)) return true;
  let r: URL;
  try {
    r = new URL(requested);
  } catch {
    return false;
  }
  if (r.protocol !== "http:" || !isLoopbackHost(r.hostname)) return false;
  return registered.some((reg) => {
    try {
      const g = new URL(reg);
      return g.protocol === "http:" && g.hostname === r.hostname && g.pathname === r.pathname && g.search === r.search;
    } catch {
      return false;
    }
  });
}

// ---------- clients ----------

export interface Client {
  client_id: string;
  kind: "dcr" | "cimd";
  client_name: string | null;
  client_uri: string | null;
  logo_uri: string | null;
  redirect_uris: string[];
}

type ClientRow = Omit<Client, "redirect_uris"> & { redirect_uris: string; fetched_at: number | null };
const parseClient = (r: ClientRow): Client => ({ ...r, redirect_uris: JSON.parse(r.redirect_uris) });

const str = (v: unknown, max = 300) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const httpsUrl = (v: unknown) => {
  const s = str(v, 2000);
  try {
    return s && new URL(s).protocol === "https:" ? s : null;
  } catch {
    return null;
  }
};

/** RFC 7591 Dynamic Client Registration (public clients only). */
export async function registerClient(body: Record<string, unknown>) {
  const uris = body.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === "string" && u.length < 2000 && allowedRedirect(u))) {
    throw new OAuthFail("invalid_redirect_uri", "redirect_uris must be https, http://localhost, or an app scheme.");
  }
  const method = body.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthFail("invalid_client_metadata", "Only public clients (token_endpoint_auth_method none) are supported.");
  const client: Client = {
    client_id: `mcp_${crypto.randomBytes(16).toString("base64url")}`,
    kind: "dcr",
    client_name: str(body.client_name, 100),
    client_uri: httpsUrl(body.client_uri),
    logo_uri: httpsUrl(body.logo_uri),
    redirect_uris: uris as string[],
  };
  await q("INSERT INTO mcp_clients (client_id, kind, client_name, client_uri, logo_uri, redirect_uris) VALUES ($1,'dcr',$2,$3,$4,$5)", [
    client.client_id,
    client.client_name,
    client.client_uri,
    client.logo_uri,
    JSON.stringify(client.redirect_uris),
  ]);
  return {
    client_id: client.client_id,
    client_id_issued_at: nowS(),
    client_name: client.client_name ?? undefined,
    client_uri: client.client_uri ?? undefined,
    logo_uri: client.logo_uri ?? undefined,
    redirect_uris: client.redirect_uris,
    token_endpoint_auth_method: "none",
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    scope: SCOPE,
  };
}

const isCimdId = (id: string) => {
  try {
    const u = new URL(id);
    return u.protocol === "https:" && u.pathname.length > 1;
  } catch {
    return false;
  }
};

function privateIp(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return privateIp(v.slice(7));
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80");
}

/** Fetches a Client ID Metadata Document, refusing private addresses, redirects and large bodies. */
async function fetchCimd(clientId: string): Promise<Client> {
  const url = new URL(clientId);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!addrs.length || addrs.some(privateIp)) throw new OAuthFail("invalid_client", "The client_id URL can't be fetched.");
  const res = await fetch(clientId, { redirect: "error", signal: AbortSignal.timeout(5000), headers: { Accept: "application/json" }, cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new OAuthFail("invalid_client", "The client_id URL can't be fetched.");
  const text = await res.text();
  if (text.length > 20_000) throw new OAuthFail("invalid_client", "Client metadata is too large.");
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new OAuthFail("invalid_client", "Client metadata isn't JSON.");
  }
  if (doc.client_id !== clientId) throw new OAuthFail("invalid_client", "Client metadata client_id doesn't match its URL.");
  const uris = doc.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || !uris.every((u) => typeof u === "string" && allowedRedirect(u))) {
    throw new OAuthFail("invalid_client", "Client metadata has no usable redirect_uris.");
  }
  const method = doc.token_endpoint_auth_method ?? "none";
  if (method !== "none") throw new OAuthFail("invalid_client", "Only public clients (token_endpoint_auth_method none) are supported.");
  return {
    client_id: clientId,
    kind: "cimd",
    client_name: str(doc.client_name, 100) ?? url.hostname,
    client_uri: httpsUrl(doc.client_uri),
    logo_uri: httpsUrl(doc.logo_uri),
    redirect_uris: (uris as string[]).slice(0, 20),
  };
}

/** Looks up a registered client, or fetches (and caches for a day) a metadata-document client. */
export async function getClient(clientId: string | null | undefined): Promise<Client> {
  if (!clientId) throw new OAuthFail("invalid_request", "client_id is required.");
  const row = await one<ClientRow>("SELECT client_id, kind, client_name, client_uri, logo_uri, redirect_uris, fetched_at::float8 AS fetched_at FROM mcp_clients WHERE client_id = $1", [clientId]);
  if (row && (row.kind === "dcr" || Date.now() - Number(row.fetched_at ?? 0) < CIMD_TTL_MS)) return parseClient(row);
  if (!isCimdId(clientId)) throw new OAuthFail("invalid_client", "Unknown client. Reconnect the app to register it again.", 401);
  const c = await fetchCimd(clientId);
  await q(
    `INSERT INTO mcp_clients (client_id, kind, client_name, client_uri, logo_uri, redirect_uris, fetched_at) VALUES ($1,'cimd',$2,$3,$4,$5,$6)
     ON CONFLICT (client_id) DO UPDATE SET client_name=excluded.client_name, client_uri=excluded.client_uri, logo_uri=excluded.logo_uri,
       redirect_uris=excluded.redirect_uris, fetched_at=excluded.fetched_at`,
    [c.client_id, c.client_name, c.client_uri, c.logo_uri, JSON.stringify(c.redirect_uris), Date.now()],
  );
  return c;
}

// ---------- authorization ----------

export interface AuthorizeRequest {
  client: Client;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  scope: string;
  resource: string;
}

/**
 * Validates an authorization request. Errors about the client or redirect_uri are thrown as OAuthFail with
 * `redirect: false` semantics (shown on the page, never sent to an unverified redirect); later errors may redirect.
 */
export async function parseAuthorize(params: URLSearchParams, origin: string): Promise<{ ok: AuthorizeRequest } | { fatal: string } | { redirectError: URL }> {
  let client: Client;
  try {
    client = await getClient(params.get("client_id"));
  } catch (e) {
    return { fatal: e instanceof OAuthFail ? e.message : "Unknown client." };
  }
  const redirectUri = params.get("redirect_uri") ?? (client.redirect_uris.length === 1 ? client.redirect_uris[0] : "");
  if (!redirectUri || !redirectMatches(client.redirect_uris, redirectUri)) return { fatal: "This app's redirect address isn't one it registered." };
  const state = params.get("state");
  const fail = (code: string, desc: string) => ({ redirectError: authRedirect(redirectUri, { error: code, error_description: desc, state }, origin) });
  if (params.get("response_type") !== "code") return fail("unsupported_response_type", "Only response_type=code is supported.");
  const challenge = params.get("code_challenge");
  if (!challenge || (params.get("code_challenge_method") ?? "plain") !== "S256") return fail("invalid_request", "PKCE with S256 is required.");
  const resource = params.get("resource");
  if (!resourceMatches(resource, origin)) return fail("invalid_target", "Unknown resource.");
  // Only one scope exists (read-only); anything else asked for, such as offline_access, is simply not granted.
  return { ok: { client, redirectUri, state, codeChallenge: challenge, scope: SCOPE, resource: resourceUrl(origin) } };
}

export function authRedirect(redirectUri: string, params: Record<string, string | null | undefined>, origin: string) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...params, iss: origin })) if (v != null) u.searchParams.set(k, v);
  return u;
}

/** Issues a one-time authorization code for the signed-in user. */
export async function issueCode(userId: string, a: AuthorizeRequest) {
  const code = randomToken("xeic");
  await q(
    `INSERT INTO mcp_tokens (token_hash, kind, user_id, client_id, scope, resource, redirect_uri, code_challenge, expires_at)
     VALUES ($1,'code',$2,$3,$4,$5,$6,$7,$8)`,
    [sha256(code), userId, a.client.client_id, a.scope, a.resource, a.redirectUri, a.codeChallenge, nowS() + CODE_TTL_S],
  );
  return code;
}

// ---------- tokens ----------

interface TokenRow {
  token_hash: string;
  kind: string;
  grant_id: string | null;
  user_id: string;
  client_id: string;
  scope: string;
  resource: string;
  redirect_uri: string | null;
  code_challenge: string | null;
  expires_at: number;
}

const TOKEN_COLS = "token_hash, kind, grant_id, user_id, client_id, scope, resource, redirect_uri, code_challenge, expires_at::float8 AS expires_at";

async function issueTokens(grantId: string, t: { user_id: string; client_id: string; scope: string; resource: string }, db = { query: q }) {
  const access = randomToken("xeia");
  const refresh = randomToken("xeir");
  const ins = `INSERT INTO mcp_tokens (token_hash, kind, grant_id, user_id, client_id, scope, resource, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`;
  await db.query(ins, [sha256(access), "access", grantId, t.user_id, t.client_id, t.scope, t.resource, nowS() + ACCESS_TTL_S]);
  await db.query(ins, [sha256(refresh), "refresh", grantId, t.user_id, t.client_id, t.scope, t.resource, nowS() + REFRESH_TTL_S]);
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: t.scope };
}

/** Token endpoint: authorization_code (with PKCE) and refresh_token (rotating) grants. */
export async function tokenGrant(p: URLSearchParams, origin: string) {
  const grant = p.get("grant_type");
  const clientId = p.get("client_id");
  if (!resourceMatches(p.get("resource"), origin)) throw new OAuthFail("invalid_target", "Unknown resource.");

  if (grant === "authorization_code") {
    const code = p.get("code") ?? "";
    const verifier = p.get("code_verifier") ?? "";
    return tx(async (t) => {
      const [row] = await t.query<TokenRow>(`DELETE FROM mcp_tokens WHERE token_hash = $1 AND kind = 'code' RETURNING ${TOKEN_COLS}`, [sha256(code)]);
      if (!row || Number(row.expires_at) < nowS()) throw new OAuthFail("invalid_grant", "The code is invalid or expired.");
      if (clientId && clientId !== row.client_id) throw new OAuthFail("invalid_grant", "The code was issued to another client.");
      const redirect = p.get("redirect_uri");
      if (redirect && redirect !== row.redirect_uri) throw new OAuthFail("invalid_grant", "redirect_uri doesn't match.");
      const expected = crypto.createHash("sha256").update(verifier).digest("base64url");
      if (!verifier || expected !== row.code_challenge) throw new OAuthFail("invalid_grant", "PKCE check failed.");
      const client = await t.query<{ client_name: string | null }>("SELECT client_name FROM mcp_clients WHERE client_id = $1", [row.client_id]);
      const grantId = crypto.randomUUID();
      await t.query("INSERT INTO mcp_grants (id, user_id, client_id, client_name, scope, resource) VALUES ($1,$2,$3,$4,$5,$6)", [
        grantId,
        row.user_id,
        row.client_id,
        client[0]?.client_name ?? null,
        row.scope,
        row.resource,
      ]);
      return issueTokens(grantId, row, t);
    });
  }

  if (grant === "refresh_token") {
    const token = p.get("refresh_token") ?? "";
    return tx(async (t) => {
      // Rotation: the old refresh token (and the grant's old access tokens) stop working.
      const [row] = await t.query<TokenRow>(`DELETE FROM mcp_tokens WHERE token_hash = $1 AND kind = 'refresh' RETURNING ${TOKEN_COLS}`, [sha256(token)]);
      if (!row || Number(row.expires_at) < nowS() || !row.grant_id) throw new OAuthFail("invalid_grant", "The refresh token is invalid or expired.");
      if (clientId && clientId !== row.client_id) throw new OAuthFail("invalid_grant", "The refresh token was issued to another client.");
      const [user] = await t.query("SELECT id FROM users WHERE id = $1 AND blocked = 0", [row.user_id]);
      if (!user) throw new OAuthFail("invalid_grant", "This account no longer has access.");
      await t.query("DELETE FROM mcp_tokens WHERE grant_id = $1 AND kind = 'access'", [row.grant_id]);
      return issueTokens(row.grant_id, row, t);
    });
  }

  throw new OAuthFail("unsupported_grant_type", "Use authorization_code or refresh_token.");
}

export interface McpAuth {
  userId: string;
  clientId: string;
  grantId: string;
  scopes: string[];
  expiresAt: number;
}

/** Checks a bearer token for the MCP endpoint: unexpired, issued for this resource, and the user isn't blocked. */
export async function verifyAccessToken(token: string | undefined, origin: string): Promise<McpAuth | null> {
  if (!token) return null;
  const row = await one<TokenRow>(
    `SELECT t.token_hash, t.kind, t.grant_id, t.user_id, t.client_id, t.scope, t.resource, t.expires_at::float8 AS expires_at
     FROM mcp_tokens t JOIN users u ON u.id = t.user_id AND u.blocked = 0
     WHERE t.token_hash = $1 AND t.kind = 'access'`,
    [sha256(token)],
  );
  if (!row || Number(row.expires_at) < nowS() || !row.grant_id || !resourceMatches(row.resource, origin)) return null;
  // Throttled "last used" for the Connected apps list.
  await q(`UPDATE mcp_grants SET last_used_at = ${SQL_NOW} WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < to_char((now() - interval '5 minutes') at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))`, [row.grant_id]);
  return { userId: row.user_id, clientId: row.client_id, grantId: row.grant_id, scopes: row.scope.split(" "), expiresAt: Number(row.expires_at) };
}

/** RFC 7009: revoking either token ends the whole grant. Unknown tokens are not an error. */
export async function revokeToken(token: string) {
  const row = await one<{ grant_id: string | null }>("SELECT grant_id FROM mcp_tokens WHERE token_hash = $1", [sha256(token)]);
  if (row?.grant_id) await q("DELETE FROM mcp_grants WHERE id = $1", [row.grant_id]);
}

// ---------- connected apps ----------

export interface ConnectedApp {
  client_id: string;
  client_name: string | null;
  /** Separate sign-ins (e.g. the same app on two computers). */
  sessions: number;
  created_at: string;
  last_used_at: string | null;
}

/** The person's connected AI apps, one row per app, most recently used first. Expired sign-ins are dropped. */
export async function listConnectedApps(userId: string): Promise<ConnectedApp[]> {
  await q("DELETE FROM mcp_grants g WHERE g.user_id = $1 AND NOT EXISTS (SELECT 1 FROM mcp_tokens t WHERE t.grant_id = g.id AND t.expires_at > $2)", [userId, nowS()]);
  return q<ConnectedApp>(
    `SELECT client_id, MAX(client_name) AS client_name, COUNT(*)::int AS sessions, MIN(created_at) AS created_at, MAX(last_used_at) AS last_used_at
     FROM mcp_grants WHERE user_id = $1 GROUP BY client_id ORDER BY MAX(COALESCE(last_used_at, created_at)) DESC`,
    [userId],
  );
}

/** Disconnects an app everywhere: every token it holds for this person stops working at once. */
export async function disconnectApp(userId: string, clientId: string) {
  await q("DELETE FROM mcp_grants WHERE user_id = $1 AND client_id = $2", [userId, clientId]);
}
