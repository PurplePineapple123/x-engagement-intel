import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { claimScan, runScan } from "@/lib/scans";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
/** The scan continues after the response, up to this long: reading every signal plus scoring a few hundred people. */
export const maxDuration = 300;

/**
 * Starts finding leads on a post, in the background. It answers right away so the person can keep using the
 * app; the post page polls /api/scan/status and fills in leads as they're found.
 * A route handler rather than a server action: the router waits for a pending server action before it navigates.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { postId?: unknown };
  const postId = typeof body.postId === "string" ? body.postId : "";
  const claim = await claimScan(postId, user.id);
  if (!claim.ok) return NextResponse.json(claim, { status: claim.error === "Unknown post." ? 404 : 409 });
  after(async () => {
    await runAsUser(user.id, () => runScan(postId));
    revalidatePath("/", "layout");
  });
  return NextResponse.json({ ok: true });
}
