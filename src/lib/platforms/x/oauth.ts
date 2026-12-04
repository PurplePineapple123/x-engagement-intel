import "server-only";
import crypto from "node:crypto";
import { one, q } from "@/lib/db";
import { env } from "@/lib/config";
import { base64url, decrypt, encrypt } from "@/lib/crypto";
import { SQL_NOW } from "@/lib/schema";
import { currentUser } from "@/lib/session";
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

export interface TokenResponse {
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

export interface XMe {
  id: string;
  username: string;
  name: string | null;
  avatarUrl: string | null;
}

/**
 * Who may sign in: admins named in ADMIN_X_USERNAMES always; blocked users never; everyone else when sign-up
 * is open (the default), or only existing users and invited handles when OPEN_SIGNUP=off.
 */
export async function maySignIn(me: XMe): Promise<{ ok: boolean; admin: boolean; reason?: "blocked" | "not_invited" }> {
  const handle = me.username.toLowerCase();
  const admin = env.adminUsernames().includes(handle);
  if (admin) return { ok: true, admin };
  const existing = await one<{ blocked: number }>("SELECT blocked FROM users WHERE id = $1", [me.id]);
  if (existing?.blocked) return { ok: false, admin: false, reason: "blocked" };
  if (existing || env.openSignup()) return { ok: true, admin: false };
  if (await one("SELECT username FROM invites WHERE username = $1", [handle])) return { ok: true, admin: false };
  return { ok: false, admin: false, reason: "not_invited" };
}

/** Creates or updates the user on sign-in and stores their X tokens (encrypted). */
export async function saveUser(t: TokenResponse | null, me: XMe, admin: boolean) {
  await q(
    `INSERT INTO users (id, username, name, avatar_url, access_token_enc, refresh_token_enc, expires_at, scopes, is_admin, budget_usd, last_login_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,${SQL_NOW})
     ON CONFLICT(id) DO UPDATE SET username=excluded.username, name=excluded.name, avatar_url=excluded.avatar_url,
       access_token_enc=COALESCE(excluded.access_token_enc, users.access_token_enc),
       refresh_token_enc=COALESCE(excluded.refresh_token_enc, users.refresh_token_enc),
       expires_at=COALESCE(excluded.expires_at, users.expires_at), scopes=COALESCE(excluded.scopes, users.scopes),
       is_admin=GREATEST(users.is_admin, excluded.is_admin), last_login_at=excluded.last_login_at`,
    [
      me.id,
      me.username,
      me.name,
      me.avatarUrl,
      t ? encrypt(t.access_token) : null,
      t?.refresh_token ? encrypt(t.refresh_token) : null,
      t ? Date.now() + t.expires_in * 1000 : null,
      t?.scope ?? null,
      admin ? 1 : 0,
      // New non-admin accounts start with a small cap; an existing user's cap is never changed here.
      admin ? null : env.newUserBudgetUsd(),
    ],
  );
  // Data from before multi-user has no owner: it belongs to the first admin who signs in.
  const u = await one<{ is_admin: number }>("SELECT is_admin FROM users WHERE id = $1", [me.id]);
  if (u?.is_admin) {
    for (const table of ["businesses", "posts", "api_calls"]) await q(`UPDATE ${table} SET owner_id = $1 WHERE owner_id IS NULL`, [me.id]);
  }
}

export interface Connection {
  platform_user_id: string;
  username: string;
  name: string | null;
  avatar_url: string | null;
  scopes: string | null;
  connected_at: string;
  expires_at: number | null;
  is_admin: number;
}

/** The signed-in user's X connection (null when signed out or tokens were removed). */
export async function getConnection(): Promise<Connection | null> {
  const u = await currentUser();
  if (!u?.connected) return null;
  return { platform_user_id: u.id, username: u.username, name: u.name, avatar_url: u.avatar_url, scopes: u.scopes, connected_at: u.created_at, expires_at: u.expires_at, is_admin: u.is_admin };
}

/** Returns a valid access token for the signed-in user, refreshing it if it expires within 2 minutes. */
export async function accessToken(): Promise<string> {
  const u = await currentUser();
  const row = u
    ? await one<{ access_token_enc: string | null; refresh_token_enc: string | null; expires_at: number }>(
        "SELECT access_token_enc, refresh_token_enc, expires_at::float8 AS expires_at FROM users WHERE id = $1",
        [u.id],
      )
    : undefined;
  if (!u || !row?.access_token_enc) throw new Error("X account is not connected.");
  if (row.expires_at - Date.now() > 120_000) return decrypt(row.access_token_enc);
  if (!row.refresh_token_enc) throw new Error("X access token expired and no refresh token is stored. Sign in again.");
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(row.refresh_token_enc) });
  await q("UPDATE users SET access_token_enc=$1, refresh_token_enc=COALESCE($2, refresh_token_enc), expires_at=$3 WHERE id=$4", [
    encrypt(t.access_token),
    t.refresh_token ? encrypt(t.refresh_token) : null,
    Date.now() + t.expires_in * 1000,
    u.id,
  ]);
  return t.access_token;
}

/** Revokes the signed-in user's X tokens (best effort) and deletes them. */
export async function disconnect(): Promise<{ revoked: boolean }> {
  let revoked = false;
  const u = await currentUser();
  if (!u) return { revoked };
  const row = await one<{ access_token_enc: string | null; refresh_token_enc: string | null }>(
    "SELECT access_token_enc, refresh_token_enc FROM users WHERE id = $1",
    [u.id],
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
  await forgetTokens(u.id);
  return { revoked };
}

export async function forgetTokens(userId: string) {
  await q("UPDATE users SET access_token_enc=NULL, refresh_token_enc=NULL, expires_at=NULL WHERE id = $1", [userId]);
}
