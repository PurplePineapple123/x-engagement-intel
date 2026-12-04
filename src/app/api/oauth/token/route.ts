import { CORS, OAuthFail, json, oauthError, publicOrigin, tokenGrant } from "@/lib/mcp/oauth";

async function params(req: Request) {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    return new URLSearchParams(Object.entries(body).filter(([, v]) => typeof v === "string") as [string, string][]);
  }
  return new URLSearchParams(await req.text());
}

/** OAuth token endpoint: authorization_code (PKCE) and refresh_token grants for MCP clients. */
export async function POST(req: Request) {
  try {
    return json(await tokenGrant(await params(req), publicOrigin(req)));
  } catch (e) {
    if (e instanceof OAuthFail) return oauthError(e);
    console.error("[mcp oauth] token failed:", e);
    return json({ error: "server_error" }, 500);
  }
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
