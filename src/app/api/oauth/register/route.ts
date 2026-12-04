import { CORS, OAuthFail, json, oauthError, registerClient } from "@/lib/mcp/oauth";

/** RFC 7591 Dynamic Client Registration (kept for MCP clients that don't use Client ID Metadata Documents). */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") throw new OAuthFail("invalid_client_metadata", "Send client metadata as JSON.");
    return json(await registerClient(body), 201);
  } catch (e) {
    if (e instanceof OAuthFail) return oauthError(e);
    console.error("[mcp oauth] register failed:", e);
    return json({ error: "server_error" }, 500);
  }
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
