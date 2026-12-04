"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import type { ModelRun } from "@/lib/scoring";

export interface ModelCompareView {
  id: number;
  running: boolean;
  finished_at: string | null;
  error: string | null;
  sample: number | null;
  runs: ModelRun[];
}

const NAME: Record<string, string> = { "claude-haiku-5-5": "Haiku", "claude-sonnet-5-5": "Sonnet", "claude-opus-5-5": "Opus" };
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

/** Admins: re-scores a sample of past leads with Haiku and Sonnet (nothing saved) and shows how often each agrees. */
export function ModelCompareCard({ latest }: { latest: ModelCompareView | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = busy || Boolean(latest?.running);

  useEffect(() => {
    if (!running) return;
    const t = setInterval(async () => {
      const r = (await fetch("/api/admin/model-compare").then((x) => x.json()).catch(() => null)) as { latest?: { finished_at: string | null } } | null;
      if (r?.latest?.finished_at) {
        setBusy(false);
        router.refresh();
      }
    }, 5000);
    return () => clearInterval(t);
  }, [running, router]);

  async function start() {
    setBusy(true);
    setError(null);
    const r = (await fetch("/api/admin/model-compare", { method: "POST" }).then((x) => x.json()).catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (!r?.ok) {
      setBusy(false);
      setError(r?.error ?? "Couldn't start the check.");
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Scoring model check</CardTitle>
          <CardDescription>
            Re-scores up to 80 of your past leads with Haiku and Sonnet and compares them with the saved verdicts (your own call wins). Nothing is saved. Costs about
            $0.25.
          </CardDescription>
        </div>
        <Button variant="outline" size="sm" onClick={start} disabled={running}>
          {running ? "Running…" : latest ? "Run again" : "Run check"}
        </Button>
      </CardHeader>
      <CardContent>
        {error && <p className="mb-2 text-sm text-muted-foreground">{error}</p>}
        {latest?.error && !running && <p className="mb-2 text-sm text-muted-foreground">Last check didn&apos;t finish: {latest.error}</p>}
        {latest && latest.runs.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead>
                <TableHead className="text-right">Same verdict</TableHead>
                <TableHead className="text-right">Qualified kept</TableHead>
                <TableHead className="text-right">New qualified</TableHead>
                <TableHead className="text-right">Q / M / N</TableHead>
                <TableHead className="text-right">Cost</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {latest.runs.map((r) => (
                <TableRow key={r.model}>
                  <TableCell>{NAME[r.model] ?? r.model}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.agree}/{r.tested} ({pct(r.agree, r.tested)})
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.qualifiedKept}/{r.qualifiedRef}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{r.qualifiedExtra}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.counts.qualified} / {r.counts.maybe} / {r.counts.not}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">${r.costUsd.toFixed(3)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
