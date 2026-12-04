"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import type { ScanState, ScanStep } from "@/lib/scans";
import { scanRuns, useRefreshWhileScanning, useScan } from "./scan-runs";
import { cn } from "@/lib/utils";

const STEPS: { key: ScanStep; label: string }[] = [
  { key: "like", label: "Likes" },
  { key: "repost", label: "Reposts" },
  { key: "quote", label: "Quotes" },
  { key: "reply", label: "Replies" },
  { key: "scoring", label: "Scoring" },
];

/**
 * The post card's live scan row: what it's reading, how many people it has found, each signal as a step,
 * and a bar along the card's bottom edge. Also refreshes the page so leads stream into the list below.
 * Shows nothing when no scan is running, apart from a short "done" note and a quiet error with Retry.
 */
export function ScanProgress({ postId, initial, scoring }: { postId: string; initial?: ScanState; scoring: boolean }) {
  const s = useScan(postId, initial);
  useRefreshWhileScanning(s);
  const steps = scoring ? STEPS : STEPS.slice(0, 4);

  // A brief "Done" after a scan this page watched, so the end is as visible as the start.
  const [done, setDone] = useState<ScanState | null>(null);
  const wasRunning = useRef(s.running);
  useEffect(() => {
    if (wasRunning.current && !s.running && !s.error) {
      setDone(s);
      const t = setTimeout(() => setDone(null), 6000);
      wasRunning.current = s.running;
      return () => clearTimeout(t);
    }
    wasRunning.current = s.running;
  }, [s]);

  if (s.error) {
    return (
      <div className="flex items-center gap-3 rounded-b-2xl border-t border-border bg-rose-50/60 px-5 py-2.5 text-[13px]">
        <span className="min-w-0 flex-1 truncate text-rose-800" title={s.error}>
          The scan stopped early{s.found ? `. ${s.found} people found so far are kept` : ""}. {firstLine(s.error)}
        </span>
        <button type="button" onClick={() => scanRuns.start(postId)} className="shrink-0 font-medium text-rose-800 hover:underline">
          Retry
        </button>
        <button type="button" onClick={() => scanRuns.clearError(postId)} className="shrink-0 text-rose-800/60 hover:text-rose-800" aria-label="Dismiss">
          <X className="size-3.5" />
        </button>
      </div>
    );
  }

  if (!s.running) {
    if (!done) return null;
    return (
      <div className="flex items-center gap-2 rounded-b-2xl border-t border-border bg-emerald-50/60 px-5 py-2.5 text-[13px] text-emerald-800">
        <Check className="size-4" />
        <span>
          Done. Found <b className="font-semibold tabular-nums">{done.found}</b> {done.found === 1 ? "person" : "people"}
          {scoring && done.toScore ? `, scored ${done.scored}` : ""}.
        </span>
      </div>
    );
  }

  const at = Math.max(0, steps.findIndex((x) => x.key === s.step));
  const within = s.step === "scoring" && s.toScore ? s.scored / s.toScore : 0.35;
  const pct = Math.min(97, Math.round(((at + within) / steps.length) * 100));
  const headline =
    s.step === "scoring"
      ? s.toScore
        ? `Scoring ${s.scored} of ${s.toScore}`
        : "Scoring"
      : `Reading ${steps[at].label.toLowerCase()}`;

  return (
    <div className="relative rounded-b-2xl border-t border-border bg-sky-50/70 px-5 pt-3 pb-3.5" role="status" aria-live="polite">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <Loader2 className="size-4 shrink-0 animate-spin text-sky-600" />
          <span className="font-semibold text-foreground">Finding leads</span>
          <span className="text-muted-foreground">·</span>
          <span className="tabular-nums">
            <b className="font-semibold text-sky-700">{s.found}</b> <span className="text-muted-foreground">found</span>
          </span>
          <span className="hidden text-muted-foreground sm:inline">· {headline}…</span>
        </div>
        <ol className="ml-auto flex items-center gap-1 text-[12px]">
          {steps.map((step, i) => {
            const state = i < at ? "done" : i === at ? "now" : "next";
            const n = step.key === "scoring" ? (s.toScore ? `${s.scored}/${s.toScore}` : null) : (s.counts[step.key as keyof ScanState["counts"]] ?? null);
            return (
              <li
                key={step.key}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2 py-0.5",
                  state === "done" && "text-foreground",
                  state === "now" && "bg-white font-medium text-sky-700 ring-1 ring-sky-200",
                  state === "next" && "text-muted-foreground/70",
                )}
              >
                {state === "done" && <Check className="size-3 text-emerald-600" />}
                {state === "now" && <span className="size-1.5 animate-pulse rounded-full bg-sky-500" />}
                {step.label}
                {n != null && state !== "next" && <span className="tabular-nums text-muted-foreground">{n}</span>}
              </li>
            );
          })}
        </ol>
      </div>
      <p className="mt-1.5 text-[12px] text-muted-foreground">Leads appear below as they&apos;re found. You can leave this page; the scan keeps running.</p>
      <div className="absolute inset-x-0 bottom-0 h-[3px] overflow-hidden rounded-b-2xl bg-sky-100">
        <div className="h-full bg-sky-500 transition-[width] duration-700 ease-out" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Placeholder under a post that has no leads yet: skeleton rows while a scan runs, a hint otherwise. */
export function ScanEmpty({ postId, initial }: { postId: string; initial?: ScanState }) {
  const s = useScan(postId, initial);
  if (!s.running) {
    return (
      <p className="mt-4 text-sm text-muted-foreground">
        Nobody listed yet. Use <span className="font-medium text-foreground">Find leads</span> above to see who replied, quoted, reposted and liked, sorted by fit.
      </p>
    );
  }
  return (
    <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-card" aria-hidden>
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3.5 last:border-b-0">
          <div className="size-10 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-2">
            <div className="h-3 w-40 animate-pulse rounded bg-muted" />
            <div className="h-3 w-3/4 animate-pulse rounded bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
  );
}

function firstLine(msg: string) {
  const line = msg.split("\n")[0].trim();
  return line.length > 140 ? `${line.slice(0, 140)}…` : line;
}
