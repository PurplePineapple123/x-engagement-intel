import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { activeBusiness, costLedger, dataMode, economics, type EconRow } from "@/lib/data";
import { budget, spend } from "@/lib/costs";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { compact } from "@/lib/utils";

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
      <TableCell className="text-right tabular-nums">${r.cost.toFixed(3)}</TableCell>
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
        <TableHead className="text-right">Reviewed</TableHead>
        <TableHead className="text-right">Relevant</TableHead>
        <TableHead className="text-right" title="Relevant accounts per 1,000 impressions">
          Rel. / 1k impr.
        </TableHead>
        <TableHead className="text-right">X cost</TableHead>
        <TableHead className="text-right">Cost / relevant</TableHead>
        <TableHead className="text-right">Convos</TableHead>
        <TableHead className="text-right">Opps</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export default async function EconomicsPage() {
  const biz = await activeBusiness();
  const mode = await dataMode();
  const [e, b, s, ledger] = await Promise.all([economics(biz.id, mode), budget(), spend(mode), costLedger(mode, 40)]);
  return (
    <div>
      <PageHeader
        title="Economics"
        description={`${mode === "live" ? "Estimated X spend from metered calls" : "Simulated costs from synthetic runs (nothing billed)"}. Relevance is your manual classification for ${biz.name}.`}
      />
      <div className="grid gap-4 px-6 py-4 md:grid-cols-4">
        <Stat label="Live budget remaining" value={`$${b.remaining.toFixed(2)}`} sub={`of $${b.limit.toFixed(2)} app-side cap`} />
        <Stat label={mode === "live" ? "Estimated X spend" : "Simulated spend"} value={`$${s.total.toFixed(3)}`} sub={`${s.calls} requests`} />
        <Stat label="Billable resources" value={`${s.user_reads + s.post_reads + s.owned_reads + s.events}`} sub={`${s.user_reads} user · ${s.post_reads} post · ${s.owned_reads} owned · ${s.events} events`} />
        <Stat label="Cost per relevant account" value={e.total.costPerRelevant === null ? "—" : `$${e.total.costPerRelevant.toFixed(3)}`} sub={`${e.total.relevant} relevant of ${e.total.accessible} accessible`} />
      </div>
      <div className="flex flex-col gap-4 px-6 pb-10">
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
              Prices verified {X_PRICING.verifiedOn}: post read ${X_PRICING.postRead}, user read ${X_PRICING.userRead}, owned read ${X_PRICING.ownedRead}, like event $
              {X_PRICING.events["like.create"]}. Engager lists are budgeted at the user-read rate until a live call confirms the billed unit. X deduplicates resources within a UTC day, so actual bills may be lower.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When (UTC)</TableHead>
                  <TableHead>Endpoint</TableHead>
                  <TableHead className="text-right">Status</TableHead>
                  <TableHead className="text-right">User</TableHead>
                  <TableHead className="text-right">Post</TableHead>
                  <TableHead className="text-right">Owned</TableHead>
                  <TableHead className="text-right">Events</TableHead>
                  <TableHead className="text-right">Est. cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ledger.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="text-xs text-muted-foreground">{c.at}</TableCell>
                    <TableCell className="font-mono text-xs">{c.endpoint}</TableCell>
                    <TableCell className="text-right text-xs">{c.status ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.user_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.post_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.owned_reads}</TableCell>
                    <TableCell className="text-right tabular-nums">{c.events}</TableCell>
                    <TableCell className="text-right tabular-nums">${c.est_cost_usd.toFixed(3)}</TableCell>
                  </TableRow>
                ))}
                {ledger.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-6 text-center text-xs text-muted-foreground">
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
