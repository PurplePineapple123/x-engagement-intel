"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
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
  /** Post page bar: a solid "Refresh now" button instead of the quiet one. */
  prominent?: boolean;
  /** Posts list row: fixed-width primary action plus an icon-only refresh. */
  compact?: boolean;
  /** Open the cost estimate straight away (arriving from the first-run "Scan this post"). */
  autoOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(props.autoOpen));
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const href = `/posts/${encodeURIComponent(props.postId)}`;
  // Closing the popover mid-scan lets the scan keep going in the background; it then only refreshes the list.
  const dismissed = useRef(false);
  const done = () => (props.hideReview || dismissed.current ? router.refresh() : router.push(href));
  const close = () => {
    if (pending) dismissed.current = true;
    setOpen(false);
  };

  if (pending && !open) {
    return (
      <Button size="sm" variant="outline" onClick={() => setOpen(true)} title="Scanning in the background. Click to see the estimate.">
        <Loader2 className="size-3.5 animate-spin" />
        Scanning…
      </Button>
    );
  }
  if (err && !open) {
    return (
      <Button size="sm" variant="outline" className="border-rose-300 text-rose-700" onClick={() => setOpen(true)} title={err}>
        Scan failed. Details
      </Button>
    );
  }

  if (props.compact && !open) {
    return props.analysed ? (
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" className="w-[104px] rounded-full" onClick={() => router.push(href)}>
          View leads
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-10 text-muted-foreground" onClick={() => setOpen(true)} title="Refresh: re-fetch new engagement" aria-label="Refresh">
          <RefreshCw className="size-3.5" />
        </Button>
      </div>
    ) : (
      <div className="flex items-center gap-1">
        <Button size="sm" className="w-[104px] rounded-full" onClick={() => setOpen(true)} title="See the cost estimate before anything runs">
          Find leads
        </Button>
        <span className="w-10 text-center text-[11px] tabular-nums text-muted-foreground" title="Worst-case cost">
          ${(props.estimate.total + (props.aiEstimate ?? 0)).toFixed(2)}
        </span>
      </div>
    );
  }
  if (props.analysed && !open) {
    return (
      <div className="flex gap-1">
        {!props.hideReview && (
          <Button size="sm" variant="outline" onClick={() => router.push(href)}>
            View leads
          </Button>
        )}
        <Button
          size="sm"
          variant={props.prominent ? "default" : "ghost"}
          className={props.prominent ? "h-8 rounded-lg px-3 text-[13px]" : undefined}
          onClick={() => setOpen(true)}
          title="Re-fetch engagement"
        >
          {props.prominent && <RefreshCw className="size-3.5" />}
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
    <div className="fixed inset-0 z-10" onClick={close} aria-hidden />
    <Button size="sm" variant="outline" disabled>
      {pending && <Loader2 className="size-3.5 animate-spin" />}
      {pending ? "Scanning…" : props.analysed ? "Refresh" : "Find leads"}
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
      {props.mode === "live" && <div className="mb-2 text-muted-foreground">Budget remaining: ${props.remaining.toFixed(3)}</div>}
      {props.blockedReason && <div className="mb-2 text-amber-700 dark:text-amber-400">{props.blockedReason}</div>}
      {over && <div className="mb-2 text-rose-600">Exceeds the remaining budget.</div>}
      {err && <div className="mb-2 text-rose-600">{err}</div>}
      {pending && <div className="mb-2 text-muted-foreground">You can close this. The scan keeps running and this row updates when it&apos;s done.</div>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={close}>
          {pending ? "Close" : "Cancel"}
        </Button>
        <Button
          size="sm"
          disabled={pending || over || Boolean(props.blockedReason)}
          onClick={() =>
            start(async () => {
              dismissed.current = false;
              setErr(null);
              const r = await importEngagementAction(props.postId);
              if (r.ok) {
                setOpen(false);
                done();
              }
              else setErr(r.error);
            })
          }
        >
          {pending ? (
            <>
              <Loader2 className="size-3.5 animate-spin" /> Running…
            </>
          ) : (
            "Confirm and run"
          )}
        </Button>
      </div>
    </div>
    </div>
  );
}
