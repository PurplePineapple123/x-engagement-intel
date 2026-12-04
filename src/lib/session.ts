import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import { cache } from "react";
import { one } from "./db";
import { env } from "./config";
import { timingSafeEqualStr } from "./crypto";

/**
 * Sign-in sessions. The app login is "Sign in with X": the X user id is the app user id.
 * The cookie is `<userId>.<expiryMs>.<hmac>`, signed with a key derived from TOKEN_ENCRYPTION_KEY.
 */
export const SESSION_COOKIE = "xei_session";
const MAX_AGE_S = 30 * 24 * 3600;

export interface User {
  id: string;
  username: string;
  name: string | null;
  avatar_url: string | null;
  is_admin: number;
  budget_usd: number | null;
  /** True when X tokens are stored (live reads possible). */
  connected: boolean;
  scopes: string | null;
  expires_at: number | null;
  created_at: string;
  /** When they finished or skipped the guided first run (null: still to do). */
  onboarded_at: string | null;
  /** The link on their X profile, if any. */
  x_website: string | null;
  /** Their X bio, if any. */
  x_bio: string | null;
}

function key(): Buffer {
  const raw = env.encryptionKey() || (env.devLogin() ? "local-dev-only" : "");
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY is not set.");
  return crypto.createHash("sha256").update(`session:${raw}`).digest();
}

const mac = (payload: string) => crypto.createHmac("sha256", key()).update(payload).digest("base64url");

export function signSession(userId: string, now = Date.now()): string {
  const payload = `${Buffer.from(userId).toString("base64url")}.${now + MAX_AGE_S * 1000}`;
  return `${payload}.${mac(payload)}`;
}

/** Returns the user id, or null when the cookie is missing, forged or expired. */
export function verifySession(value: string | undefined, now = Date.now()): string | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 3) return null;
  const [id, exp, sig] = parts;
  if (!timingSafeEqualStr(sig, mac(`${id}.${exp}`))) return null;
  if (!(Number(exp) > now)) return null;
  return Buffer.from(id, "base64url").toString("utf8");
}

// Next's request APIs are loaded lazily so this module also works in plain Node (tests, scripts).
const cookies = async () => (await import("next/headers")).cookies();

export async function startSession(userId: string) {
  (await cookies()).set(SESSION_COOKIE, signSession(userId), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function endSession() {
  (await cookies()).delete(SESSION_COOKIE);
}

// Tests run outside a request, so they pick the user explicitly.
let testUserId: string | null = null;
export function setUserForTests(id: string | null) {
  testUserId = id;
}

// Background jobs (the monitor cron) act for one user at a time without a cookie.
const jobUser = new AsyncLocalStorage<string>();
export function runAsUser<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return jobUser.run(userId, fn);
}

async function sessionUserId(): Promise<string | null> {
  if (testUserId) return testUserId;
  try {
    return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
  } catch {
    return null; // outside a request (e.g. webhook processing, scripts)
  }
}

export async function loadUser(id: string): Promise<User | null> {
  return (
    (await one<User>(
      `SELECT id, username, name, avatar_url, is_admin, budget_usd::float8 AS budget_usd, scopes, created_at, onboarded_at, x_website, x_bio,
              expires_at::float8 AS expires_at, (access_token_enc IS NOT NULL) AS connected
       FROM users WHERE id = $1 AND blocked = 0`,
      [id],
    )) ?? null
  );
}

/** The signed-in user, or null. Memoised per request. */
const requestUser = cache(async (): Promise<User | null> => {
  const id = await sessionUserId();
  return id ? loadUser(id) : null;
});
export async function currentUser(): Promise<User | null> {
  const job = jobUser.getStore();
  return job ? loadUser(job) : requestUser();
}

/** The signed-in user; sends anyone else to the sign-in page. */
export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u && testUserId === null && !(await inRequest())) throw new Error("Not signed in.");
  if (!u) (await import("next/navigation")).redirect("/login");
  return u!;
}

async function inRequest() {
  try {
    await cookies();
    return true;
  } catch {
    return false;
  }
}

/** Where to go after sign-in (an AI app's consent page). Only same-site paths are allowed. */
export const NEXT_COOKIE = "xei_next";
export const safeNext = (v: unknown) => (typeof v === "string" && v.startsWith("/") && !v.startsWith("//") && !v.includes("\\") ? v : null);
