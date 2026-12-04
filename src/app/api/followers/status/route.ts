import { NextResponse } from "next/server";
import { followerRun } from "@/lib/followers";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Progress of the signed-in user's background follower run. */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ running: false }, { status: 401 });
  return NextResponse.json(await followerRun(user.id), {
    headers: { "Cache-Control": "no-store" },
  });
}
