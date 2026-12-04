import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { INSTRUCTIONS, registerTools } from "@/lib/mcp/tools";
import { MCP_PATH, SCOPE, publicOrigin, verifyAccessToken } from "@/lib/mcp/oauth";

/**
 * Remote MCP server (Streamable HTTP, stateless). Claude, ChatGPT, Cursor and other MCP clients connect to
 * <app>/api/mcp, sign in through the app's OAuth server (src/lib/mcp/oauth.ts), and get read-only tools
 * scoped to the person who approved them.
 */
const handler = createMcpHandler((server) => registerTools(server), {
  serverInfo: { name: "engagement-intel", version: "1.0.0" },
  instructions: INSTRUCTIONS,
  telemetry: false,
});

const authed = withMcpAuth(
  handler,
  async (req, token) => {
    const auth = await verifyAccessToken(token, publicOrigin(req));
    if (!auth) return undefined;
    return { token: token!, clientId: auth.clientId, scopes: auth.scopes, expiresAt: auth.expiresAt, extra: { userId: auth.userId, grantId: auth.grantId } };
  },
  { required: true, requiredScopes: [SCOPE], resourceMetadataPath: `/.well-known/oauth-protected-resource${MCP_PATH}` },
);

// withMcpAuth builds its metadata URL from the forwarded host; APP_URL (if set) must win, so rewrite the origin first.
async function route(req: Request) {
  const res = await authed(req);
  if (res.status === 401 || res.status === 403) {
    const h = new Headers(res.headers);
    const www = h.get("WWW-Authenticate");
    if (www) h.set("WWW-Authenticate", www.replace(/resource_metadata="[^"]*"/, `resource_metadata="${publicOrigin(req)}/.well-known/oauth-protected-resource${MCP_PATH}"`));
    h.set("Access-Control-Expose-Headers", "WWW-Authenticate");
    h.set("Access-Control-Allow-Origin", "*");
    return new Response(res.body, { status: res.status, headers: h });
  }
  return res;
}

export const OPTIONS = () =>
  new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "*",
      "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
      "Access-Control-Max-Age": "86400",
    },
  });

export { route as GET, route as POST, route as DELETE };
export const maxDuration = 60;
