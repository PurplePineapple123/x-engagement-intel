import { CORS, json, protectedResourceMetadata, publicOrigin } from "@/lib/mcp/oauth";

/** RFC 9728 protected resource metadata, at the root and at /.well-known/oauth-protected-resource/api/mcp. */
export const GET = (req: Request) => json(protectedResourceMetadata(publicOrigin(req)), 200, { "Cache-Control": "public, max-age=300" });
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
