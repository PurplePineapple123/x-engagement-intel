import { after, NextResponse } from "next/server";
import { q } from "@/lib/db";
import { currentUser } from "@/lib/session";
import { runQueuedModelCompares } from "@/lib/scoring";

export const dynamic = "force-dynamic";
/** Two models over up to 80 people, in batches of 25: well inside this. */
export const maxDuration = 300;

const MODELS = "claude-haiku-5-5,claude-sonnet-5-5";

/**
 * Admins only: queues a scoring model check (Haiku vs Sonnet on already-scored leads, nothing saved) and runs it
 * after the response. The Economics card polls GET for the result.
 */
export async function POST() {
  const user = await currentUser();
  if (!user?.is_admin) return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  await q("INSERT INTO model_compares (owner_id, models) VALUES ($1, $2)", [user.id, MODELS]);
  after(() => runQueuedModelCompares());
  return NextResponse.json({ ok: true });
}

export async function GET() {
  const user = await currentUser();
  if (!user?.is_admin) return NextResponse.json({ ok: false, error: "Admins only." }, { status: 403 });
  const rows = await q<{ id: number; started_at: string | null; finished_at: string | null; error: string | null }>(
    "SELECT id, started_at, finished_at, error FROM model_compares WHERE owner_id = $1 ORDER BY id DESC LIMIT 1",
    [user.id],
  );
  return NextResponse.json({ ok: true, latest: rows[0] ?? null });
}
