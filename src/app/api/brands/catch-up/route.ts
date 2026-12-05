import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { claimCatchUp, runCatchUp } from "@/lib/brands";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Scores every lead that has no verdict yet for one business (a business added or given an ICP after its
 * leads were found), in the background. A route handler, not a server action, so navigation never waits on it.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { businessId?: unknown };
  const businessId = Number(body.businessId);
  if (!Number.isInteger(businessId)) return NextResponse.json({ ok: false, error: "Unknown business." }, { status: 400 });
  if (!(await claimCatchUp(user.id, businessId))) return NextResponse.json({ ok: false, error: "Already scoring." }, { status: 409 });
  after(async () => {
    await runAsUser(user.id, () => runCatchUp(user.id, businessId));
    revalidatePath("/", "layout");
  });
  return NextResponse.json({ ok: true });
}
