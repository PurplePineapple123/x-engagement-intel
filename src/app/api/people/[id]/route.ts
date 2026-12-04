import { NextResponse } from "next/server";
import { activeBusiness, getPerson } from "@/lib/data";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * One person's engagement trail for the lead quick-view panel. A plain GET (not a server action)
 * so stepping quickly through leads isn't queued behind other actions and stale requests can be aborted.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/people/[id]">) {
  const u = await currentUser();
  if (!u) return NextResponse.json(null, { status: 401 });
  const { id } = await ctx.params;
  const biz = await activeBusiness();
  const person = await getPerson(decodeURIComponent(id), biz.id);
  if (!person) return NextResponse.json(null, { status: 404 });
  return NextResponse.json(
    { person, owner: { name: u.name, username: u.username, avatarUrl: u.avatar_url } },
    { headers: { "Cache-Control": "no-store" } },
  );
}
