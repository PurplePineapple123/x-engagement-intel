import "server-only";
import { one, q } from "@/lib/db";
import { X_API } from "./fields";
import { accessToken } from "./oauth";

/**
 * Reconciliation against what X actually charged.
 *
 * GET /2/usage/credits returns the payer's real credit balance in USD (docs.x.com, Dec 2026).
 * It has no per-day breakdown, so we snapshot it next to the app's own running X estimate.
 * Between any two snapshots, the balance drop is what X charged and the estimate delta is what
 * the app thought it spent. Caveats: the X developer account may pay for other apps too, and
 * top-ups or free grants raise the balance; windows with a top-up are flagged.
 */

export interface XCredits {
  total_balance: number;
  prepaid_balance: number;
  free_balance: number;
}

/** Live X estimate across every user, the figure X's balance should track. */
async function estimatedXSpend() {
  return (await one<{ t: number }>("SELECT COALESCE(SUM(est_cost_usd),0)::float8 AS t FROM api_calls WHERE platform = 'x' AND mode = 'live'"))!.t;
}

export async function fetchCredits(): Promise<XCredits | null> {
  try {
    const res = await fetch(`${X_API}/usage/credits`, { headers: { Authorization: `Bearer ${await accessToken()}` }, cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { data?: XCredits };
    return typeof body.data?.total_balance === "number" ? body.data : null;
  } catch {
    return null;
  }
}

/**
 * Records a balance snapshot. Throttled so page loads don't hammer the endpoint;
 * `force` is for the before/after of a scan, where the window matters.
 */
export async function snapshotBalance(reason: string, opts: { force?: boolean; minGapMs?: number } = {}) {
  if (!opts.force) {
    const last = await one<{ at: string }>("SELECT at FROM x_balance ORDER BY id DESC LIMIT 1");
    if (last && Date.now() - new Date(last.at).getTime() < (opts.minGapMs ?? 5 * 60_000)) return null;
  }
  const c = await fetchCredits();
  if (!c) return null;
  await q("INSERT INTO x_balance (total_usd, prepaid_usd, free_usd, est_x_usd, reason) VALUES ($1,$2,$3,$4,$5)", [
    c.total_balance,
    c.prepaid_balance,
    c.free_balance,
    await estimatedXSpend(),
    reason,
  ]);
  return c;
}

export interface ReconWindow {
  from: string;
  to: string;
  charged: number;
  estimated: number;
  /** The balance went up (top-up or free grant), so the charge in this window can't be read off it. */
  topUp: boolean;
}

/** Consecutive snapshot pairs, newest first, plus totals over the windows without a top-up. */
export async function reconciliation(limit = 12) {
  const snaps = await q<{ at: string; total_usd: number; prepaid_usd: number | null; free_usd: number | null; est_x_usd: number }>(
    "SELECT at, total_usd, prepaid_usd, free_usd, est_x_usd FROM x_balance ORDER BY id DESC LIMIT $1",
    [limit + 1],
  );
  const windows: ReconWindow[] = [];
  for (let i = 0; i + 1 < snaps.length; i++) {
    const to = snaps[i];
    const from = snaps[i + 1];
    // prepaid + free can go negative while total is clamped at 0, so prefer the raw parts.
    const bal = (s: typeof to) => (s.prepaid_usd ?? s.total_usd) + (s.free_usd ?? 0);
    const charged = bal(from) - bal(to);
    windows.push({ from: from.at, to: to.at, charged, estimated: to.est_x_usd - from.est_x_usd, topUp: charged < -0.0005 });
  }
  const clean = windows.filter((w) => !w.topUp);
  return {
    latest: snaps[0] ?? null,
    windows,
    charged: clean.reduce((s, w) => s + w.charged, 0),
    estimated: clean.reduce((s, w) => s + w.estimated, 0),
  };
}
