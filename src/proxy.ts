import { NextResponse, type NextRequest } from "next/server";

/**
 * Sends signed-out visitors to the sign-in page. This only checks that a session cookie exists;
 * every data access verifies the signature and loads the user (src/lib/session.ts).
 */
export function proxy(req: NextRequest) {
  if (req.cookies.has("xei_session")) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", req.url));
}

export const config = {
  matcher: ["/((?!login|api/auth|api/webhooks|api/cron|_next/static|_next/image|favicon.ico).*)"],
};
