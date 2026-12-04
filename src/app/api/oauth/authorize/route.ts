import { NextResponse } from "next/server";
import { authRedirect, issueCode, parseAuthorize, publicOrigin } from "@/lib/mcp/oauth";
import { currentUser } from "@/lib/session";

/** The consent form's submit: Allow issues a one-time code, Cancel returns access_denied. Both go back to the app. */
export async function POST(req: Request) {
  const origin = publicOrigin(req);
  // Same-site form posts only (the session cookie is SameSite=Lax too).
  const from = req.headers.get("origin");
  if (from && from !== origin && from !== new URL(req.url).origin) return new NextResponse("Forbidden", { status: 403 });
  const form = await req.formData();
  const query = new URLSearchParams(String(form.get("q") ?? ""));
  const user = await currentUser();
  if (!user) return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`, origin), 303);
  const parsed = await parseAuthorize(query, origin);
  if ("fatal" in parsed) return new NextResponse(parsed.fatal, { status: 400 });
  if ("redirectError" in parsed) return NextResponse.redirect(parsed.redirectError, 303);
  const a = parsed.ok;
  if (form.get("decision") !== "allow") {
    return NextResponse.redirect(authRedirect(a.redirectUri, { error: "access_denied", error_description: "The user cancelled.", state: a.state }, origin), 303);
  }
  const code = await issueCode(user.id, a);
  return NextResponse.redirect(authRedirect(a.redirectUri, { code, state: a.state }, origin), 303);
}
