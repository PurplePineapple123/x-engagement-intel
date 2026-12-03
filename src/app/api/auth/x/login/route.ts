import { NextResponse } from "next/server";
import { gates, hasXCredentials } from "@/lib/config";
import { buildAuthorizeUrl } from "@/lib/platforms/x/oauth";

export async function GET(req: Request) {
  if (!gates.liveOwnReads()) {
    return NextResponse.redirect(new URL("/connect?error=gate", req.url));
  }
  if (!hasXCredentials()) {
    return NextResponse.redirect(new URL("/connect?error=credentials", req.url));
  }
  return NextResponse.redirect(await buildAuthorizeUrl());
}
