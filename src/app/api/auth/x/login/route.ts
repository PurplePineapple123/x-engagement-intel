import { NextResponse } from "next/server";
import { hasXCredentials } from "@/lib/config";
import { buildAuthorizeUrl } from "@/lib/platforms/x/oauth";
import { NEXT_COOKIE, safeNext } from "@/lib/session";

export async function GET(req: Request) {
  if (!hasXCredentials()) return NextResponse.redirect(new URL("/login?error=credentials", req.url));
  const res = NextResponse.redirect(await buildAuthorizeUrl());
  // Remember where to return after X sends the person back (e.g. an AI app's consent page).
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  if (next) res.cookies.set(NEXT_COOKIE, next, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 600 });
  return res;
}
