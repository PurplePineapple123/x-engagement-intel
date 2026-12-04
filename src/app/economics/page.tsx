import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { activeBusiness, costLedger, dataMode, economics, type EconRow } from "@/lib/data";
import { budget, spend, spendByPlatform } from "@/lib/costs";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { reconciliation, snapshotBalance } from "@/lib/platforms/x/balance";
import { currentUser } from "@/lib/session";
import { compact } from "@/lib/utils";
import { q } from "@/lib/db";
import { ModelCompareCard, type ModelCompareView } from "@/components/model-compare-card";

function Row({ r, bold }: { r: EconRow; bold?: boolean }) {
  return (
    <TableRow className={bold ? "font-medium" : ""}>
      <TableCell className="max-w-72 truncate" title={r.label}>
        {r.label}
      </TableCell>
      <TableCell className="text-right tabular-nums">{r.posts}</TableCell>
      <TableCell className="text-right tabular-nums">{compact(r.impressions)}</TableCell>
      <TableCell className="text-right tabular-nums">{compact(r.engagement)}</TableCell>
      <TableCell className="text-right tabular-nums">{r.accessible}</TableCell>
      <TableCell className="text-right tabular-nums">{r.reviewed}</TableCell>
      <TableCell className="text-right tabular-nums">
        {r.relevant}
        {r.reviewed ? <span className="text-muted-foreground"> ({Math.round((r.relevant / r.reviewed) * 100)}%)</span> : null}
      </TableCell>
      <TableCell className="text-right tabular-nums">{r.per1k === null ? "—" : r.per1k.toFixed(2)}</TableCell>
      <TableCell className="text-right tabular-nums">${r.xCost.toFixed(3)}</TableCell>
      <TableCell className="text-right tabular-nums">${r.aiCost.toFixed(3)}</TableCell>
      <TableCell className="text-right tabular-nums">{r.costPerRelevant === null ? "—" : `$${r.costPerRelevant.toFixed(3)}`}</TableCell>
      <TableCell className="text-right tabular-nums">{r.conversations}</TableCell>
      <TableCell className="text-right tabular-nums">{r.opportunities}</TableCell>
    </TableRow>
  );
}

function Head() {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>Group</TableHead>
        <TableHead className="text-right">Posts</TableHead>
        <TableHead className="text-right">Impr.</TableHead>
        <TableHead className="text-right">Engagement</TableHead>
        <TableHead className="text-right">Accessible</TableHead>
        <TableHead className="text-right" title="Scored by the AI or reviewed by you">
          Reviewed
        </TableHead>
        <TableHead className="text-right" title="Qualified by the AI, or marked relevant by you. Your own call wins.">
          Qualified
        </TableHead>
        <TableHead className="text-right" title="Qualified accounts per 1,000 impressions">
          Qual. / 1k impr.
        </TableHead>
        <TableHead className="text-right">X cost</TableHead>
        <TableHead className="text-right" title="Claude scoring for this post">
          AI cost
        </TableHead>
        <TableHead className="text-right" title="X + AI cost per qualified account">
          Cost / qualified
        </TableHead>
        <TableHead className="text-right">Convos</TableHead>
        <TableHead className="text-right">Opps</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export default async function EconomicsPage() {
  const biz = await activeBusiness();
  const mode = await dataMode();
  const me = await currentUser();
  const admin = Boolean(me?.is_admin) && mode === "live";
  // Admins see X's real balance; a page load records a snapshot at most every 5 minutes.
  if (admin) await snapshotBalance("economics page");
  const [e, b, s, byPlatform, ledger, recon] = await Promise.all([
    economics(biz.id, mode),
    budget(),
    spend(mode),
    spendByPlatform(mode),
    costLedger(mode, 40),
    admin ? reconciliation() : Promise.resolve(null),
  ]);
  const PLATFORM: Record<string, string> = { x: "X API", anthropic: "Claude (AI scoring)", firecrawl: "Firecrawl", hunter: "Hunter", pdl: "People Data Labs" };
  const dup = byPlatform.reduce((n, p) => n + p.dup, 0);
  return (
    <div>
      <PageHeader
        title="Economics"
        description={`${mode === "live" ? "Your spend, metered per request" : "Simulated costs from synthetic runs (nothing billed)"}. Qualified uses the AI verdict for ${biz.name}, or your own call where you made one.`}
      />
      <div className="grid gap-4 px-6 py-4 md:grid-cols-4">
        <Stat label="Live budget remaining" value={`$${b.remaining.toFixed(2)}`} sub={`of $${b.limit.toFixed(2)} app-side cap`} />
        <Stat label={mode === "live" ? "Your spend" : "Simulated spend"} value={`$${s.total.toFixed(3)}`} sub={`${s.calls} requests`} />
        <Stat
          label="By provider"
          value={byPlatform.length ? byPlatform.map((p) => `$${p.total.toFixed(2)}`).join(" · ") : "—"}
          sub={byPlatform.map((p) => PLATFORM[p.platform] ?? p.platform).join(" · ") || "No spend yet"}
        />
        <Stat label="Cost per qualified account" value={e.total.costPerRelevant === null ? "—" : `$${e.total.costPerRelevant.toFixed(3)}`} sub={`${e.total.relevant} qualified of ${e.total.accessible} found`} />
      </div>
      <div className="flex flex-col gap-4 px-6 pb-10">
        {admin && <ModelCompareCard latest={await latestCompare(me!.id)} />}
        {recon && <Reconciliation recon={recon} />}
        <Card>
          <CardHeader>
            <CardTitle>First experiment: content type vs. commercial value</CardTitle>
            <CardDescription>Analysed posts only. Assign each post to an arm on the Posts page. Outcomes are attributed to every post the account engaged with.</CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <Head />
              <TableBody>
                {e.byCategory.map((r) => (
                  <Row key={r.key} r={r} />
                ))}
                <Row r={e.total} bold />
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>By post</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <Head />
              <TableBody>
                {e.byPost.map((r) => (
                  <Row key={r.key} r={r} />
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Request ledger</CardTitle>
            <CardDescription>
              X prices verified {X_PRICING.verifiedOn}: post ${X_PRICING.postRead}, user ${X_PRICING.userRead}, owned post ${X_PRICING.ownedRead}, image or video $
              {X_PRICING.mediaRead} (expansions bill since {X_PRICING.expansionsBilledSince}). X charges each resource once per UTC day, so repeats are not charged
              {dup ? ` (${dup} skipped so far)` : ""}. Likers and reposters are charged at the user rate until X&apos;s balance shows otherwise. Claude, Firecrawl, Hunter and People Data Labs are priced from each response.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When (UTC)</TableHead>
                  <TableHead>Endpoint</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">User</TableHead>
                  <TableHead className="text-right">Post</TableHead>
                  <TableHead className="text-right">Owned</TableHead>
                  <TableHead className="text-right">Media</TableHead>
                  <TableHead className="text-right" title="Already charged earlier today, so free">
                    Repeats
                  </TableHead>
                  <TableHead className="text-right">Est. cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-xs text-muted-foreground">{c.at}</TableCell>
                    <TableCell className="max-w-64 truncate font-mono text-xs" title={c.note ?? undefined}>
                      {c.endpoint}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{PLATFORM[c.platform] ?? c.platform}</TableCell>
                    <TableCell className="text-right text-xs">{c.status ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.user_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.post_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.owned_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.media_reads}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">{c.dup_resources || ""}</TableCell>
                    <TableCell className="text-right tabular-nums">${c.est_cost_usd.toFixed(3)}</TableCell>
                  </TableRow>
                ))}
                {ledger.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="py-6 text-center text-xs text-muted-foreground">
                      No requests yet.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <Card>
      <CardContent className="pt-4">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">{sub}</div>
      </CardContent>
    </Card>
  );
}

function Reconciliation({ recon }: { recon: Awaited<ReturnType<typeof reconciliation>> }) {
  const gap = recon.charged - recon.estimated;
  const fmt = (iso: string) => iso.replace("T", " ").replace(/:\d\dZ$/, "");
  return (
    <Card>
      <CardHeader>
        <CardTitle>Checked against X&apos;s real balance</CardTitle>
        <CardDescription>
          Admin only. The app reads your X credit balance before and after every scan, and when you open this page (at most every 5 minutes). Between two readings, the
          drop in balance is what X actually charged. Your X developer account also pays for any other apps on it, so their usage shows up here too. Windows with a top-up
          are left out of the totals.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {!recon.latest ? (
          <p className="text-sm text-muted-foreground">No balance reading yet. X didn&apos;t return one, or nothing has run since this was added.</p>
        ) : (
          <>
            <div className="mb-4 grid gap-4 md:grid-cols-4">
              <Stat label="X balance now" value={`$${recon.latest.total_usd.toFixed(2)}`} sub={`read ${fmt(recon.latest.at)} UTC`} />
              <Stat label="X charged" value={`$${recon.charged.toFixed(3)}`} sub="sum of balance drops" />
              <Stat label="App estimated (X only)" value={`$${recon.estimated.toFixed(3)}`} sub="same windows, all users" />
              <Stat
                label="Gap"
                value={`${gap >= 0 ? "+" : "−"}$${Math.abs(gap).toFixed(3)}`}
                sub={recon.estimated > 0 ? `X charged ${Math.round((recon.charged / recon.estimated) * 100)}% of the estimate` : "nothing estimated yet"}
              />
            </div>
            {recon.windows.length > 0 && (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>From (UTC)</TableHead>
                    <TableHead>To (UTC)</TableHead>
                    <TableHead className="text-right">X charged</TableHead>
                    <TableHead className="text-right">App estimated</TableHead>
                    <TableHead className="text-right">Gap</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recon.windows.map((w) => (
                    <TableRow key={w.from + w.to} className={w.topUp ? "text-muted-foreground" : ""}>
                      <TableCell className="text-xs">{fmt(w.from)}</TableCell>
                      <TableCell className="text-xs">{fmt(w.to)}</TableCell>
                      <TableCell className="text-right tabular-nums">{w.topUp ? "top-up" : `$${w.charged.toFixed(3)}`}</TableCell>
                      <TableCell className="text-right tabular-nums">${w.estimated.toFixed(3)}</TableCell>
                      <TableCell className="text-right tabular-nums">{w.topUp ? "—" : `${w.charged - w.estimated >= 0 ? "+" : "−"}$${Math.abs(w.charged - w.estimated).toFixed(3)}`}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

/** The admin's latest scoring model check, for the Economics card. */
async function latestCompare(owner: string): Promise<ModelCompareView | null> {
  const r = (
    await q<{ id: number; started_at: string | null; finished_at: string | null; result: string | null; error: string | null }>(
      "SELECT id, started_at, finished_at, result, error FROM model_compares WHERE owner_id = $1 ORDER BY id DESC LIMIT 1",
      [owner],
    )
  )[0];
  if (!r) return null;
  const parsed = r.result ? (JSON.parse(r.result) as { sample: number; runs: ModelCompareView["runs"] }) : null;
  return { id: r.id, running: !r.finished_at, finished_at: r.finished_at, error: r.error, sample: parsed?.sample ?? null, runs: parsed?.runs ?? [] };
}
