import { CORS, revokeToken } from "@/lib/mcp/oauth";

/** RFC 7009 token revocation. Always 200, even for unknown tokens. */
export async function POST(req: Request) {
  const token = new URLSearchParams(await req.text()).get("token");
  if (token) await revokeToken(token);
  return new Response(null, { status: 200, headers: CORS });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
