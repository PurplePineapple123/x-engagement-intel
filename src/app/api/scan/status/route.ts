import { NextResponse } from "next/server";
import { scanStates } from "@/lib/scans";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Progress of the signed-in user's background scans, for ?ids=a,b. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json([], { status: 401 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 50);
  return NextResponse.json(await scanStates(user.id, ids), { headers: { "Cache-Control": "no-store" } });
}
