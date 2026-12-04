import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { claimFollowerRun, FOLLOWERS, runFollowerJob } from "@/lib/followers";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
/** The run continues after the response, up to this long. A first check of 1,000 plus scoring fits well inside it. */
export const maxDuration = 300;

/**
 * Starts a follower check ("check") or scores followers still waiting for a verdict ("score"), in the background.
 * It answers right away, so the person can keep using the app; the panel polls /api/followers/status.
 * A route handler rather than a server action: the router waits for a pending server action before it navigates.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    kind?: string;
    limit?: number;
  };
  const kind = body.kind === "score" ? "score" : "check";
  const limit = FOLLOWERS.firstRunOptions.includes(Number(body.limit) as never) ? Number(body.limit) : undefined;
  if (!(await claimFollowerRun(user.id, kind === "score" ? "scoring" : "reading"))) {
    return NextResponse.json({ ok: false, error: "A follower check is already running." }, { status: 409 });
  }
  after(async () => {
    await runAsUser(user.id, () => runFollowerJob(user.id, kind, limit));
    revalidatePath("/", "layout");
  });
  return NextResponse.json({ ok: true });
}
