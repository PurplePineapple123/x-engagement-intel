"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import type { CatchUp } from "@/lib/brands";

const money = (n: number) => (n < 0.01 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

/**
 * Leads found before this business existed (or had an ICP) have no verdict for it. One click scores them in
 * the background; the page refreshes while it runs so verdicts fill in.
 */
export function BrandCatchUp({ state }: { state: CatchUp }) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Fresh state from the server (after the refresh that follows starting) owns the spinner from then on.
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    setStarting(false);
  }
  const running = state.running || starting;

  useEffect(() => {
    if (!state.running) return;
    const t = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(t);
  }, [state.running, router]);

  if (!running && !state.unscored && !state.error) return null;

  const begin = async () => {
    setError(null);
    setStarting(true);
    const r = await fetch("/api/brands/catch-up", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ businessId: state.businessId }) })
      .then((x) => x.json() as Promise<{ ok: boolean; error?: string }>)
      .catch(() => ({ ok: false, error: "Couldn't reach the server." }));
    if (!r.ok && r.error !== "Already scoring.") {
      setStarting(false);
      setError(r.error ?? "Couldn't start.");
      return;
    }
    router.refresh();
  };

  const failed = !running && (error ?? state.error);
  return (
    <div className="mb-3 flex items-center gap-2 rounded-lg bg-sky-50/70 px-3 py-2 text-[13px] text-sky-950 ring-1 ring-sky-200 ring-inset" data-brand-catch-up>
      {running ? (
        <>
          <Loader2 className="size-3.5 shrink-0 animate-spin text-sky-700" />
          <span className="min-w-0 flex-1">
            Scoring leads for {state.name}… {state.unscored > 0 && <span className="text-sky-900/70 tabular-nums">{state.unscored} left</span>}
          </span>
        </>
      ) : failed ? (
        <>
          <span className="size-2 shrink-0 rounded-full bg-amber-500" />
          <span className="min-w-0 flex-1 truncate">Scoring for {state.name} stopped: {failed}</span>
          <button type="button" onClick={begin} className="font-medium hover:underline">
            Retry
          </button>
        </>
      ) : (
        <>
          <span className="size-2 shrink-0 rounded-full bg-sky-600" />
          <span className="min-w-0 flex-1">
            {state.unscored} {state.unscored === 1 ? "lead hasn't" : "leads haven't"} been scored for {state.name} yet.
          </span>
          <button
            type="button"
            onClick={begin}
            className="inline-flex h-7 shrink-0 items-center rounded-md bg-foreground px-2.5 text-xs font-medium text-background hover:bg-foreground/90"
            title="Runs in the background. AI cost only; no X reads."
          >
            Score them · ≈{money(state.estimate)}
          </button>
        </>
      )}
    </div>
  );
}
