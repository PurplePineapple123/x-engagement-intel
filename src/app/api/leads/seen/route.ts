import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { markLeadsSeen, markLeadViewed } from "@/lib/data";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Clears New badges. `{ id }` marks one lead seen (opened in the quick view); `{ at }` marks everything found up
 * to that time seen (leaving the Leads page). A route rather than a server action, so it never holds up navigation,
 * and it accepts sendBeacon on page close.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { id?: unknown; at?: unknown };
  if (typeof body.id === "string" && body.id) await markLeadViewed(body.id);
  else if (typeof body.at === "string") await markLeadsSeen(body.at);
  else return NextResponse.json({ ok: false }, { status: 400 });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
