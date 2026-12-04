import { after, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { activeBusiness, audience } from "@/lib/data";
import { enrichLead, enrichmentReady, estimateEnrichment, markQueued, setStepError } from "@/lib/enrichment";
import { assertWithinBudget } from "@/lib/costs";
import { currentUser, runAsUser } from "@/lib/session";

export const dynamic = "force-dynamic";
/** The run continues after the response, up to this long: 25 leads, 4 at a time, fit well inside it. */
export const maxDuration = 300;

/**
 * Enriches up to 25 leads in the background. It answers once they're queued, so the person can keep
 * using the app; cards poll /api/enrich/progress and refresh when each one lands.
 * A route handler rather than a server action: the router waits for a pending server action before it navigates.
 */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ ok: false, error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = [...new Set(Array.isArray(body.ids) ? body.ids.map(String) : [])].slice(0, 25);
  const off = enrichmentReady();
  if (off) return NextResponse.json({ ok: false, error: off }, { status: 400 });
  const biz = await activeBusiness();
  // Only leads from this user's own list.
  const mine = new Set((await audience({ businessId: biz.id, removed: "include" })).map((m) => m.account_id));
  const todo = ids.filter((id) => mine.has(id));
  if (!todo.length) return NextResponse.json({ ok: false, error: "Nothing to enrich." }, { status: 400 });
  try {
    await assertWithinBudget(estimateEnrichment().total);
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
  await markQueued(todo, biz.id);
  after(async () => {
    await runAsUser(user.id, async () => {
      for (let i = 0; i < todo.length; i += 4) {
        await Promise.all(
          todo.slice(i, i + 4).map((id) =>
            // enrichLead saves its own failures; this catches the ones before it starts (budget, protected).
            enrichLead(id, biz).catch((e) => setStepError(id, biz.id, e instanceof Error ? e.message : String(e))),
          ),
        );
      }
    });
    revalidatePath("/", "layout");
  });
  return NextResponse.json({ ok: true, ids: todo });
}
