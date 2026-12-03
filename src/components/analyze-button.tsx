"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { importEngagementAction } from "@/app/actions";

export interface Estimate {
  lines: { label: string; userReads: number; postReads: number; cost: number }[];
  total: number;
}

/**
 * Two-step: first click shows the worst-case cost; second click runs it.
 * Already-analysed posts navigate straight to the audience view.
 */
export function AnalyzeButton(props: {
  postId: string;
  analysed: boolean;
  mode: "live" | "synthetic";
  estimate: Estimate;
  /** Estimated Claude cost to score everyone, when AI scoring is on. */
  aiEstimate?: number | null;
  remaining: number;
  blockedReason?: string | null;
  size?: "sm" | "default";
  /** On the post page itself there is nothing to navigate to. */
  hideReview?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const href = `/posts/${encodeURIComponent(props.postId)}`;
  const done = () => (props.hideReview ? router.refresh() : router.push(href));

  if (props.analysed && !open) {
    return (
      <div className="flex gap-1">
        {!props.hideReview && (
          <Button size="sm" variant="outline" onClick={() => router.push(href)}>
            View leads
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setOpen(true)} title="Re-fetch engagement">
          Refresh
        </Button>
      </div>
    );
  }
  if (!open) {
    return (
      <Button size="sm" onClick={() => setOpen(true)}>
        Find leads
      </Button>
    );
  }
  const over = props.mode === "live" && props.estimate.total > props.remaining;
  return (
    <div className="relative inline-block">
    <Button size="sm" variant="outline" disabled>
      {props.analysed ? "Refresh" : "Find leads"}
    </Button>
    <div className="absolute right-0 top-full z-20 mt-2 w-80 rounded-xl border border-border bg-card p-4 text-left text-xs shadow-xl">
      <div className="mb-2 font-medium">{props.mode === "live" ? "Estimated cost (worst case)" : "Simulated cost (sample data, not billed)"}</div>
      <ul className="mb-2 space-y-1">
        {props.estimate.lines.map((l) => (
          <li key={l.label} className="flex justify-between gap-2 text-muted-foreground">
            <span>{l.label}</span>
            <span className="tabular-nums">${l.cost.toFixed(3)}</span>
          </li>
        ))}
        {props.aiEstimate != null && (
          <li className="flex justify-between gap-2 text-muted-foreground">
            <span>AI scoring (Claude)</span>
            <span className="tabular-nums">${props.aiEstimate.toFixed(3)}</span>
          </li>
        )}
      </ul>
      <div className="mb-2 flex justify-between border-t border-border pt-2 font-medium">
        <span>Total</span>
        <span className="tabular-nums">${(props.estimate.total + (props.aiEstimate ?? 0)).toFixed(3)}</span>
      </div>
      {props.aiEstimate != null && (
        <div className="mb-2 flex justify-between gap-2 text-muted-foreground">
          <span>Then AI scoring (Claude)</span>
          <span className="tabular-nums">~${props.aiEstimate.toFixed(3)}</span>
        </div>
      )}
      {props.mode === "live" && <div className="mb-2 text-muted-foreground">Budget remaining: ${props.remaining.toFixed(3)}</div>}
      {props.blockedReason && <div className="mb-2 text-amber-700 dark:text-amber-400">{props.blockedReason}</div>}
      {over && <div className="mb-2 text-rose-600">Exceeds the remaining budget.</div>}
      {err && <div className="mb-2 text-rose-600">{err}</div>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          size="sm"
          disabled={pending || over || Boolean(props.blockedReason)}
          onClick={() =>
            start(async () => {
              const r = await importEngagementAction(props.postId);
              if (r.ok) {
                setOpen(false);
                done();
              }
              else setErr(r.error);
            })
          }
        >
          {pending ? "Running…" : "Confirm and run"}
        </Button>
      </div>
    </div>
    </div>
  );
}
