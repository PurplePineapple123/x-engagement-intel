import { NextResponse } from "next/server";
import { hasXCredentials } from "@/lib/config";
import { buildAuthorizeUrl } from "@/lib/platforms/x/oauth";

export async function GET(req: Request) {
  if (!hasXCredentials()) return NextResponse.redirect(new URL("/login?error=credentials", req.url));
  return NextResponse.redirect(await buildAuthorizeUrl());
}
