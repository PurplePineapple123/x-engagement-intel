"use client";

import { useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Popover } from "@/components/ui/popover";
import type { ScanState } from "@/lib/scans";
import { scanRuns, useScan } from "./scan-runs";

export interface Estimate {
  lines: { label: string; userReads: number; postReads: number; cost: number }[];
  total: number;
}

/**
 * Two-step: first click shows the worst-case cost; second click starts the scan in the background and,
 * from a list, opens the post page, where its progress shows and leads fill in as they're found.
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
  /** The scan's state at render time, so a reload mid-scan keeps showing it. */
  scan?: ScanState;
  /** Open the cost estimate straight away (arriving from the first-run "Scan this post"). */
  autoOpen?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(Boolean(props.autoOpen));
  const [starting, setStarting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  const scan = useScan(props.postId, props.scan);
  const href = `/posts/${encodeURIComponent(props.postId)}`;
  const close = () => {
    setOpen(false);
    setErr(null);
  };
  const confirm = async () => {
    setStarting(true);
    setErr(null);
    const e = await scanRuns.start(props.postId);
    setStarting(false);
    if (e) return setErr(e);
    setOpen(false);
    if (!props.hideReview) router.push(href);
  };

  if (scan.running) {
    // On the post page the progress strip carries the detail; elsewhere this opens it.
    const label = scan.step === "scoring" ? "Scoring…" : scan.found ? `Found ${scan.found}…` : "Finding…";
    return props.hideReview ? (
      <Button size="sm" variant="outline" disabled className="h-8 rounded-lg px-3 text-[13px]">
        <Loader2 className="size-3.5 animate-spin" />
        Finding leads…
      </Button>
    ) : (
      <Button
        size="sm"
        variant="outline"
        className={props.compact ? "h-8 w-[104px] rounded-lg text-[13px] text-sky-700" : "text-sky-700"}
        onClick={() => router.push(href)}
        title="Finding leads in the background. Open the post to watch them come in."
      >
        <Loader2 className="size-3.5 animate-spin" />
        {label}
      </Button>
    );
  }

  if (props.compact && !open) {
    return props.analysed ? (
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" className="h-8 w-[104px] rounded-lg text-[13px]" onClick={() => router.push(href)}>
          View leads
        </Button>
        <Button size="icon" variant="ghost" className="h-8 w-10 text-muted-foreground" onClick={() => setOpen(true)}
          data-tip={`Refresh leads: re-read new likes, replies and quotes. Up to $${(props.estimate.total + (props.aiEstimate ?? 0)).toFixed(2)}; you'll see the estimate first.`}
          aria-label="Refresh leads"
        >
          <RefreshCw className="size-3.5" />
        </Button>
      </div>
    ) : (
      <div className="flex items-center gap-1">
        <Button size="sm" variant="outline" className="h-8 w-[104px] rounded-lg text-[13px]" onClick={() => setOpen(true)} title="See the cost estimate before anything runs">
          Find leads
        </Button>
        <span className="w-10 cursor-help text-center text-[11px] tabular-nums text-muted-foreground" data-tip="Most this scan can cost (X reads plus AI scoring)">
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
      <Button size="sm" className={props.prominent ? "h-8 rounded-lg px-3 text-[13px]" : undefined} onClick={() => setOpen(true)}>
        Find leads
      </Button>
    );
  }
  const over = props.mode === "live" && props.estimate.total > props.remaining;
  return (
    <div ref={anchor} className="relative inline-block">
    <Button size="sm" variant="outline" disabled className={props.prominent ? "h-8 rounded-lg px-3 text-[13px]" : undefined}>
      {props.analysed ? "Refresh" : "Find leads"}
    </Button>
    <Popover anchor={anchor} open onClose={close} className="w-80 rounded-xl border border-border bg-card p-4 text-left text-xs shadow-xl">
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
      {!err && <div className="mb-2 text-muted-foreground">It runs in the background. Leads show up as they&apos;re found, and you can keep using the app.</div>}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={close}>
          Cancel
        </Button>
        <Button size="sm" disabled={starting || over || Boolean(props.blockedReason)} onClick={confirm}>
          {starting && <Loader2 className="size-3.5 animate-spin" />}
          Confirm and run
        </Button>
      </div>
    </Popover>
    </div>
  );
}
