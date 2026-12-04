import { CORS, authServerMetadata, json, publicOrigin } from "@/lib/mcp/oauth";

/** Same metadata at the OIDC discovery path, for clients that only probe there. */
export const GET = (req: Request) => json(authServerMetadata(publicOrigin(req)), 200, { "Cache-Control": "public, max-age=300" });
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
