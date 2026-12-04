import { NextResponse } from "next/server";
import { findCompetitors } from "@/lib/competitor-ai";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
/** Claude searches the web for handles, then each is looked up on X: usually 20-40 seconds. */
export const maxDuration = 120;

/**
 * Finds competitors while the first run drafts the ICP. A route rather than a server action so it runs
 * alongside the draft (server actions from one page run one after another).
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; website?: unknown };
  const name = typeof body.name === "string" ? body.name.slice(0, 200) : "";
  const website = typeof body.website === "string" ? body.website.slice(0, 500) : "";
  try {
    const r = await runAsUser(user.id, () => findCompetitors({ name, website }));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
}
