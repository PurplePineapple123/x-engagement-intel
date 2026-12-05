import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends signed-out visitors to the sign-in page. This only checks that a session cookie exists;
 * every data access verifies the signature and loads the user (src/lib/session.ts).
 * The MCP endpoint and its OAuth routes authenticate with bearer tokens instead, so they're not matched.
 */
export function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (req.cookies.has("xei_session")) {
    // The OAuth consent page renders without the app sidebar; the layout reads this header.
    // So does the guided first run for new accounts.
    if (path.startsWith("/oauth/") || path === "/welcome") {
      const headers = new Headers(req.headers);
      headers.set("x-xei-bare", "1");
      return NextResponse.next({ request: { headers } });
    }
    return NextResponse.next();
  }
  // The homepage is public: signed-out visitors see the landing page there.
  if (path === "/") return NextResponse.next();
  const login = new URL("/login", req.url);
  // An AI app asking for access: come back to its consent page after signing in.
  if (path === "/oauth/authorize") login.searchParams.set("next", path + req.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!site|login|privacy|terms|opengraph-image|twitter-image|robots.txt|landing/|api/auth|api/webhooks|api/cron|api/mcp|api/oauth|\\.well-known|_next/static|_next/image|favicon.ico).*)"],
};
