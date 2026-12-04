import { NextResponse } from "next/server";
import { runDueMonitors } from "@/lib/monitor";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Vercel Cron calls this hourly (vercel.json). Vercel sends `Authorization: Bearer $CRON_SECRET`
 * when CRON_SECRET is set; without it the route refuses to run.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const results = await runDueMonitors();
  return NextResponse.json({ ran: results.length, results });
}
