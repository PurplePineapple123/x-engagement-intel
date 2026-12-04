import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { recordCall } from "@/lib/costs";
import { X_API, USER_FIELDS } from "@/lib/platforms/x/fields";
import { consumeState, exchangeCode, maySignIn, saveUser } from "@/lib/platforms/x/oauth";
import { mapUser, type XUser } from "@/lib/platforms/x/map";
import { q } from "@/lib/db";
import { websiteFor } from "@/lib/web";
import { NEXT_COOKIE, safeNext, startSession } from "@/lib/session";

/** "Sign in with X": the OAuth callback both signs the person in and stores their X tokens. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (q: string) => NextResponse.redirect(new URL(`/login?${q}`, req.url));

  const err = url.searchParams.get("error");
  if (err) return back(`error=${encodeURIComponent(err)}`);

  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const verifier = await consumeState(state);
  if (!verifier || !code) return back("error=invalid_state");

  try {
    const token = await exchangeCode(code, verifier);
    const res = await fetch(`${X_API}/users/me?user.fields=${USER_FIELDS}`, {
      headers: { Authorization: `Bearer ${token.access_token}` },
      cache: "no-store",
    });
    const body = (await res.json()) as { data?: XUser };
    if (!res.ok || !body.data) return back(`error=${encodeURIComponent(`users/me ${res.status}`)}`);
    const me = mapUser(body.data);
    const who = { id: me.platformUserId, username: me.username, name: me.name, avatarUrl: me.avatarUrl };
    const access = await maySignIn(who);
    await recordCall({ platform: "x", mode: "live", endpoint: "GET /users/me", status: res.status, usage: { userReads: 1 }, ownerId: access.ok ? who.id : null, note: access.ok ? "sign-in" : `sign-in refused @${who.username}` });
    // Refused (blocked, or not invited in invite-only mode): keep nothing of theirs (the token is simply dropped).
    if (!access.ok) return back(`error=${access.reason ?? "not_invited"}&handle=${encodeURIComponent(who.username)}`);
    await saveUser(token, who, access.admin);
    // Their profile link prefills the company website on the first-run screen.
    await q("UPDATE users SET x_website = $1, x_bio = $2 WHERE id = $3", [websiteFor({ website: me.website, bio: me.bio }), me.bio, who.id]);
    await startSession(who.id);
    const next = safeNext((await cookies()).get(NEXT_COOKIE)?.value);
    const done = NextResponse.redirect(new URL(next ?? "/", req.url));
    done.cookies.delete(NEXT_COOKIE);
    return done;
  } catch (e) {
    console.error("[x oauth] callback failed:", e instanceof Error ? e.message : e);
    return back("error=token_exchange_failed");
  }
}
