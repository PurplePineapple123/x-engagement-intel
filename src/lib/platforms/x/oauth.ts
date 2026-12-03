import "server-only";
import crypto from "node:crypto";
import { one, q } from "@/lib/db";
import { env } from "@/lib/config";
import { base64url, decrypt, encrypt } from "@/lib/crypto";
import { SQL_NOW } from "@/lib/schema";
import { X_AUTHORIZE_URL, X_REVOKE_URL, X_SCOPES, X_TOKEN_URL } from "./fields";

const STATE_TTL_MS = 10 * 60 * 1000;

export async function buildAuthorizeUrl(): Promise<string> {
  const state = base64url(crypto.randomBytes(24));
  const verifier = base64url(crypto.randomBytes(48));
  const challenge = base64url(crypto.createHash("sha256").update(verifier).digest());
  await q("DELETE FROM oauth_states WHERE created_at < $1", [Date.now() - STATE_TTL_MS]);
  await q("INSERT INTO oauth_states (state, code_verifier, created_at) VALUES ($1,$2,$3)", [state, verifier, Date.now()]);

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
export async function consumeState(state: string): Promise<string | null> {
  // DELETE … RETURNING makes the state strictly single-use, even under concurrent callbacks.
  const row = await one<{ code_verifier: string; created_at: string | number }>(
    "DELETE FROM oauth_states WHERE state = $1 RETURNING code_verifier, created_at",
    [state],
  );
  if (!row || Date.now() - Number(row.created_at) > STATE_TTL_MS) return null;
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

export async function saveConnection(t: TokenResponse, me: { id: string; username: string; name: string | null; avatarUrl: string | null }) {
  await q(
    `INSERT INTO connections (platform, platform_user_id, username, name, avatar_url, access_token_enc, refresh_token_enc, expires_at, scopes)
     VALUES ('x',$1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT(platform) DO UPDATE SET platform_user_id=excluded.platform_user_id, username=excluded.username, name=excluded.name,
       avatar_url=excluded.avatar_url, access_token_enc=excluded.access_token_enc, refresh_token_enc=excluded.refresh_token_enc,
       expires_at=excluded.expires_at, scopes=excluded.scopes, connected_at=${SQL_NOW}`,
    [
      me.id,
      me.username,
      me.name,
      me.avatarUrl,
      encrypt(t.access_token),
      t.refresh_token ? encrypt(t.refresh_token) : null,
      Date.now() + t.expires_in * 1000,
      t.scope,
    ],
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

export async function getConnection(): Promise<Connection | null> {
  return (
    (await one<Connection>(
      "SELECT platform_user_id, username, name, avatar_url, scopes, connected_at, expires_at::float8 AS expires_at FROM connections WHERE platform='x'",
    )) ?? null
  );
}

/** Returns a valid access token, refreshing it if it expires within 2 minutes. */
export async function accessToken(): Promise<string> {
  const row = await one<{ access_token_enc: string; refresh_token_enc: string | null; expires_at: number }>(
    "SELECT access_token_enc, refresh_token_enc, expires_at::float8 AS expires_at FROM connections WHERE platform='x'",
  );
  if (!row) throw new Error("X account is not connected.");
  if (row.expires_at - Date.now() > 120_000) return decrypt(row.access_token_enc);
  if (!row.refresh_token_enc) throw new Error("X access token expired and no refresh token is stored. Reconnect.");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(row.refresh_token_enc) });
  await q("UPDATE connections SET access_token_enc=$1, refresh_token_enc=COALESCE($2, refresh_token_enc), expires_at=$3 WHERE platform='x'", [
    encrypt(t.access_token),
    t.refresh_token ? encrypt(t.refresh_token) : null,
    Date.now() + t.expires_in * 1000,
  ]);
  return t.access_token;
}

/** Best-effort token revocation, then always delete the stored tokens. */
export async function disconnect(): Promise<{ revoked: boolean }> {
  let revoked = false;
  const row = await one<{ access_token_enc: string; refresh_token_enc: string | null }>(
    "SELECT access_token_enc, refresh_token_enc FROM connections WHERE platform='x'",
  );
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
  await q("DELETE FROM connections WHERE platform='x'");
  return { revoked };
}
