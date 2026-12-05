import { NextResponse } from "next/server";
import { runDueMonitors, runDueOwnPostChecks } from "@/lib/monitor";
import { runDueFollowerChecks } from "@/lib/followers";
import { runDueCompetitorFollowerChecks } from "@/lib/competitor-followers";
import { runDueCompetitorPostRefreshes } from "@/lib/data";
import { runQueuedModelCompares } from "@/lib/scoring";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Vercel Cron calls this hourly (vercel.json): post monitors, daily follower checks and competitors' new followers. Vercel sends `Authorization: Bearer $CRON_SECRET`
 * when CRON_SECRET is set; without it the route refuses to run.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  // Auto-check new posts first: it hands new posts to auto-monitor, which scans them in the same run.
  const ownPosts = await runDueOwnPostChecks();
  const results = await runDueMonitors();
  // Daily follower checks ride the same hourly cron; each user's check is due once a day.
  const followers = await runDueFollowerChecks();
  // And tracked competitors' new followers, once a day each.
  const competitorFollowers = await runDueCompetitorFollowerChecks();
  // Daily refresh of tracked competitors' newest posts, for users who turned it on.
  const competitorPosts = await runDueCompetitorPostRefreshes();
  // Admin model comparisons, when one is queued.
  const modelCompares = await runQueuedModelCompares();
  return NextResponse.json({ ran: results.length, results, followers, competitorFollowers, competitorPosts, modelCompares, ownPosts });
}
