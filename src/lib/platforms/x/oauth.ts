import "server-only";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { env } from "@/lib/config";
import { base64url, decrypt, encrypt } from "@/lib/crypto";
import { X_AUTHORIZE_URL, X_REVOKE_URL, X_SCOPES, X_TOKEN_URL } from "./fields";

const STATE_TTL_MS = 10 * 60 * 1000;

export function buildAuthorizeUrl(): string {
  const state = base64url(crypto.randomBytes(24));
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash("sha256").update(verifier).digest());
  const c = db();
  c.prepare("DELETE FROM oauth_states WHERE created_at < ?").run(Date.now() - STATE_TTL_MS);
  c.prepare("INSERT INTO oauth_states (state, code_verifier, created_at) VALUES (?,?,?)").run(state, verifier, Date.now());

  const u = new URL(X_AUTHORIZE_URL);
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", env.clientId());
  u.searchParams.set("redirect_uri", env.redirectUri());
  u.searchParams.set("scope", X_SCOPES.join(" "));
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  return u.toString();
}

/** Single-use state check. Returns the PKCE verifier or null. */
export function consumeState(state: string): string | null {
  const c = db();
  const row = c.prepare("SELECT code_verifier, created_at FROM oauth_states WHERE state = ?").get(state) as
    | { code_verifier: string; created_at: number }
    | undefined;
  c.prepare("DELETE FROM oauth_states WHERE state = ?").run(state);
  if (!row || Date.now() - row.created_at > STATE_TTL_MS) return null;
  return row.code_verifier;
}

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  token_type: string;
}

function basicAuth() {
  return "Basic " + Buffer.from(`${encodeURIComponent(env.clientId())}:${encodeURIComponent(env.clientSecret())}`).toString("base64");
}

async function tokenRequest(body: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(X_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth() },
    body: new URLSearchParams({ client_id: env.clientId(), ...body }),
    cache: "no-store",
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`X token endpoint ${res.status}: ${JSON.stringify(json)}`);
  return json as TokenResponse;
}

export function exchangeCode(code: string, verifier: string) {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: env.redirectUri(), code_verifier: verifier });
}

export function saveConnection(t: TokenResponse, me: { id: string; username: string; name: string | null; avatarUrl: string | null }) {
  db()
    .prepare(
      `INSERT INTO connections (platform, platform_user_id, username, name, avatar_url, access_token_enc, refresh_token_enc, expires_at, scopes)
       VALUES ('x',?,?,?,?,?,?,?,?)
       ON CONFLICT(platform) DO UPDATE SET platform_user_id=excluded.platform_user_id, username=excluded.username, name=excluded.name,
         avatar_url=excluded.avatar_url, access_token_enc=excluded.access_token_enc, refresh_token_enc=excluded.refresh_token_enc,
         expires_at=excluded.expires_at, scopes=excluded.scopes, connected_at=datetime('now')`,
    )
    .run(
      me.id,
      me.username,
      me.name,
      me.avatarUrl,
      encrypt(t.access_token),
      t.refresh_token ? encrypt(t.refresh_token) : null,
      Date.now() + t.expires_in * 1000,
      t.scope,
    );
}

export interface Connection {
  platform_user_id: string;
  username: string;
  name: string | null;
  avatar_url: string | null;
  scopes: string | null;
  connected_at: string;
  expires_at: number | null;
}

export function getConnection(): Connection | null {
  return (
    (db()
      .prepare("SELECT platform_user_id, username, name, avatar_url, scopes, connected_at, expires_at FROM connections WHERE platform='x'")
      .get() as Connection | undefined) ?? null
  );
}

/** Returns a valid access token, refreshing it if it expires within 2 minutes. */
export async function accessToken(): Promise<string> {
  const row = db().prepare("SELECT access_token_enc, refresh_token_enc, expires_at FROM connections WHERE platform='x'").get() as
    | { access_token_enc: string; refresh_token_enc: string | null; expires_at: number }
    | undefined;
  if (!row) throw new Error("X account is not connected.");
  if (row.expires_at - Date.now() > 120_000) return decrypt(row.access_token_enc);
  if (!row.refresh_token_enc) throw new Error("X access token expired and no refresh token is stored. Reconnect.");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(row.refresh_token_enc) });
  db()
    .prepare("UPDATE connections SET access_token_enc=?, refresh_token_enc=COALESCE(?, refresh_token_enc), expires_at=? WHERE platform='x'")
    .run(encrypt(t.access_token), t.refresh_token ? encrypt(t.refresh_token) : null, Date.now() + t.expires_in * 1000);
  return t.access_token;
}

/** Best-effort token revocation, then always delete the stored tokens. */
export async function disconnect(): Promise<{ revoked: boolean }> {
  let revoked = false;
  const row = db().prepare("SELECT access_token_enc, refresh_token_enc FROM connections WHERE platform='x'").get() as
    | { access_token_enc: string; refresh_token_enc: string | null }
    | undefined;
  if (row && env.clientId()) {
    for (const [enc, hint] of [
      [row.refresh_token_enc, "refresh_token"],
      [row.access_token_enc, "access_token"],
    ] as const) {
      if (!enc) continue;
      try {
        const res = await fetch(X_REVOKE_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: basicAuth() },
          body: new URLSearchParams({ token: decrypt(enc), token_type_hint: hint, client_id: env.clientId() }),
        });
        revoked = revoked || res.ok;
      } catch {
        /* ignore: local deletion below is what matters */
      }
    }
  }
  db().prepare("DELETE FROM connections WHERE platform='x'").run();
  return { revoked };
}
