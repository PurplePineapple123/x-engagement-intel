import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { claimCompetitorFollowerRun, runCompetitorFollowerJob } from "@/lib/competitor-followers";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Starts tracking a competitor's followers, or checks them now, in the background. Answers right away; the
 * panel refreshes while the run is going. A route handler, not a server action, so navigation isn't blocked.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { competitorId?: number; start?: number };
  const id = Number(body.competitorId);
  if (!Number.isInteger(id)) return NextResponse.json({ ok: false, error: "Unknown competitor." }, { status: 400 });
  if (!(await claimCompetitorFollowerRun(id, user.id))) {
    return NextResponse.json({ ok: false, error: "A follower check for this account is already running." }, { status: 409 });
  }
  const start = Number(body.start) || undefined;
  after(async () => {
    await runAsUser(user.id, () => runCompetitorFollowerJob(id, { start }));
    revalidatePath("/", "layout");
  });
  return NextResponse.json({ ok: true });
}
