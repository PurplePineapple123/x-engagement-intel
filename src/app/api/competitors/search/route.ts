import { NextResponse } from "next/server";
import { searchAccounts } from "@/lib/data";
import { currentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

/**
 * Typeahead for the Add competitor box: ?q=<text>&x=1. Known accounts are free; x=1 also asks X's user search
 * (billed per account returned). A GET route, not a server action, so keystrokes never queue behind each other.
 */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ known: [], x: null }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const r = await searchAccounts(String(sp.get("q") ?? "").slice(0, 200), { x: sp.get("x") === "1" });
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}
