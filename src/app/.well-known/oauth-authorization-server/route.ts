import { CORS, authServerMetadata, json, publicOrigin } from "@/lib/mcp/oauth";

/** RFC 8414 authorization server metadata for MCP clients. */
export const GET = (req: Request) => json(authServerMetadata(publicOrigin(req)), 200, { "Cache-Control": "public, max-age=300" });
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
