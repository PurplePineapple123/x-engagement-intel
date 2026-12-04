import { NextResponse } from "next/server";
import { activeBusiness } from "@/lib/data";
import { enrichProgress } from "@/lib/enrichment";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/** Which step each running enrichment is on. A plain GET, so it isn't queued behind the running server action. */
export async function GET(req: Request) {
  if (!(await currentUser())) return NextResponse.json({}, { status: 401 });
  const ids = (new URL(req.url).searchParams.get("ids") ?? "").split(",").filter(Boolean).slice(0, 50);
  if (!ids.length) return NextResponse.json({});
  const biz = await activeBusiness();
  return NextResponse.json(await enrichProgress(ids, biz.id), { headers: { "Cache-Control": "no-store" } });
}
