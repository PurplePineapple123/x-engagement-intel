"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleDashed, Copy, Loader2, Sparkles, TriangleAlert } from "lucide-react";
import { enrichRuns, useEnrichRuns, type Step } from "./enrich-runs";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { cn } from "@/lib/utils";
import { ICON_BUTTON, Tip } from "./verdict";
import { enrichAction } from "@/app/actions";

export interface EnrichConfig {
  /** Why enrichment can't run (gate off, synthetic data), or null when it can. */
  blocked: string | null;
  estimate: { lines: { label: string; cost: number }[]; total: number };
  remaining: number;
}

interface RuleHit {
  when: string;
  points: number;
  discard: boolean;
  evidence: string | null;
}

export interface EnrichmentView {
  status: "no_website" | "discarded" | "below_threshold" | "passed" | "error";
  domain: string | null;
  company_name: string | null;
  company_summary: string | null;
  rule_hits: RuleHit[];
  keyword_hits: string[];
  post_points: number;
  total_score: number;
  threshold: number;
  email: string | null;
  email_score: number | null;
  steps: string[];
  cost_usd: number;
  error: string | null;
  site_error?: string | null;
}

/** Turns a raw provider error into one short line; the full text stays behind "Details". */
export function friendlyError(raw: string) {
  if (/firecrawl/i.test(raw)) return "Couldn't read their website.";
  if (/hunter/i.test(raw)) return "Email lookup failed.";
  if (/budget|spending limit/i.test(raw)) return raw;
  if (/anthropic|claude|overloaded/i.test(raw)) return "The AI check failed. Try again in a minute.";
  if (/X API/i.test(raw)) return "X didn't return their posts.";
  return "Something went wrong.";
}

/** Enrich one or more leads: first click shows the worst-case cost, second click runs it. */
export function EnrichButton({
  ids,
  config,
  label = "Enrich",
  size = "sm",
}: {
  ids: string[];
  config: EnrichConfig;
  label?: string;
  /** "icon": a quiet icon-only button with a tooltip, for lead cards and the quick view. */
  size?: "sm" | "xs" | "icon";
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const [batch, setBatch] = useState<string[]>([]);
  const runs = useEnrichRuns();
  const n = Math.min(ids.length, 25);
  const total = config.estimate.total * n;
  const over = total > config.remaining;
  const done = batch.filter((id) => runs.steps[id] === "done").length;
  const busy = pending && batch.length > 0;
  const run = () => {
    const todo = ids.slice(0, 25);
    setBatch(todo);
    setMsg(null);
    enrichRuns.start(todo);
    setOpen(false); // carries on in the background; progress shows on each card
    start(async () => {
      const r = await enrichAction(todo);
      enrichRuns.finish(todo, r.ok ? null : r.error);
      if (!r.ok && todo.length > 1) setMsg(r.error);
      router.refresh();
    });
  };
  const confirm = (
        <div className="absolute right-0 top-full z-20 mt-2 w-80 rounded-xl border border-border bg-card p-4 text-left text-xs shadow-xl">
          <div className="mb-2 font-medium">
            Worst-case cost{n > 1 ? ` for ${n} leads` : ""} (later steps only run if a lead passes)
          </div>
          <ul className="mb-2 space-y-1">
            {config.estimate.lines.map((l) => (
              <li key={l.label} className="flex justify-between gap-2 text-muted-foreground">
                <span>{l.label}</span>
                <span className="tabular-nums">${(l.cost * n).toFixed(3)}</span>
              </li>
            ))}
          </ul>
          <div className="mb-2 flex justify-between border-t border-border pt-2 font-medium">
            <span>Total</span>
            <span className="tabular-nums">${total.toFixed(3)}</span>
          </div>
          <div className="mb-2 text-muted-foreground">Budget remaining: ${config.remaining.toFixed(3)}</div>
          {ids.length > 25 && <div className="mb-2 text-muted-foreground">Runs the first 25. Click again for the rest.</div>}
          {config.blocked && <div className="mb-2 text-amber-700">{config.blocked}</div>}
          {over && <div className="mb-2 text-rose-600">Exceeds the remaining budget.</div>}
          {busy && <div className="mb-2 text-muted-foreground">Already running. Progress shows on each lead.</div>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={busy || over || Boolean(config.blocked)} onClick={run}>
              Confirm and run
            </Button>
          </div>
        </div>
  );
  if (size === "icon") {
    const step = runs.steps[ids[0]];
    const running = busy || (step != null && step !== "done");
    return (
      <div className="relative inline-flex">
        <Tip label={running ? "Enriching…" : label} hint="E" hide={open}>
          <button
            type="button"
            data-enrich-trigger
            onClick={() => setOpen((o) => !o)}
            disabled={!n}
            aria-label={label}
            aria-expanded={open}
            className={cn(ICON_BUTTON, open && "bg-muted text-foreground", running && "text-violet-600")}
          >
            {running ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          </button>
        </Tip>
        {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />}
        {open && confirm}
      </div>
    );
  }
  return (
    <div className="relative inline-block">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!n && !busy}
        className={cn(
          size === "xs"
            ? "relative inline-flex items-center gap-1 overflow-hidden rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
            : cn(control, "relative overflow-hidden"),
        )}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        {busy ? (batch.length > 1 ? `Enriching ${done} of ${batch.length}` : "Enriching…") : label}
        {busy && batch.length > 1 && (
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-muted">
            <span className="block h-full bg-emerald-500 transition-all" style={{ width: `${Math.max(4, (done / batch.length) * 100)}%` }} />
          </span>
        )}
      </button>
      {msg && !open && batch.length > 1 && (
        <div className="absolute right-0 top-full z-10 mt-1 w-64 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">
          {friendlyError(msg)}{" "}
          <button className="underline" onClick={() => setMsg(null)}>
            Dismiss
          </button>
        </div>
      )}
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />}
      {open && confirm}
    </div>
  );
}

const STATUS: Record<EnrichmentView["status"], { label: string; cls: string }> = {
  passed: { label: "Passed", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  below_threshold: { label: "Below pass score", cls: "bg-muted text-muted-foreground border-border" },
  discarded: { label: "Discarded", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  no_website: { label: "No website", cls: "bg-muted text-muted-foreground border-border" },
  error: { label: "Error", cls: "bg-amber-50 text-amber-800 border-amber-200" },
};

/** The enrichment result on a lead card. */
export function EnrichmentResult({ e }: { e: EnrichmentView }) {
  const [copied, setCopied] = useState(false);
  const s = STATUS[e.status];
  // A failed run is a quiet note, not a card: nothing was charged and the button beside it retries.
  if (e.status === "error")
    return <p className="mt-2 text-xs text-muted-foreground">Not enriched yet. {friendlyError(e.error ?? "")} Nothing was charged; use Retry enrich to try again.</p>;
  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded border px-1.5 py-0.5 text-xs font-medium", s.cls)}>{s.label}</span>
        {e.status !== "no_website" && (
          <span className="text-xs text-muted-foreground tabular-nums">
            Score {round(e.total_score)} / {round(e.threshold)}
          </span>
        )}
        {e.company_name && (
          <span className="font-medium">
            {e.company_name}
            {e.domain && <span className="ml-1 font-normal text-muted-foreground">· {e.domain}</span>}
          </span>
        )}
        {e.email && (
          <button
            onClick={() => {
              navigator.clipboard?.writeText(e.email!);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="ml-auto inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-xs hover:bg-muted"
            title={e.email_score != null ? `Hunter confidence ${e.email_score}` : undefined}
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {e.email}
          </button>
        )}
      </div>
      {e.company_summary && <p className="mt-1 text-xs text-muted-foreground">{e.company_summary}</p>}
      {e.site_error && (
        <details className="mt-1 text-xs text-amber-800">
          <summary className="cursor-pointer select-none">Their site couldn&apos;t be read, so this was scored from the bio (not charged).</summary>
          <p className="mt-1 break-words text-muted-foreground">{e.site_error}</p>
        </details>
      )}
      {(e.rule_hits.length > 0 || e.keyword_hits.length > 0) && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {e.rule_hits.map((h) => (
            <span
              key={h.when}
              title={h.evidence ?? undefined}
              className={cn(
                "rounded-full border px-2 py-0.5 text-xs",
                h.discard ? "border-rose-200 bg-rose-50 text-rose-700" : h.points < 0 ? "border-border bg-card text-muted-foreground" : "border-emerald-200 bg-emerald-50 text-emerald-800",
              )}
            >
              {h.discard ? "Discard" : `${h.points > 0 ? "+" : ""}${round(h.points)}`} · {h.when}
            </span>
          ))}
          {e.keyword_hits.length > 0 && (
            <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-xs text-sky-800">
              +{round(e.post_points)} · posts mention {e.keyword_hits.join(", ")}
            </span>
          )}
        </div>
      )}
      <details className="mt-1.5 text-xs text-muted-foreground">
        <summary className="cursor-pointer select-none">How we got here · ${e.cost_usd.toFixed(3)}</summary>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          {e.steps.map((st, i) => (
            <li key={i}>{st}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;

const STEPS: { key: Exclude<Step, "queued" | "done">; label: string }[] = [
  { key: "crawl", label: "Reading website" },
  { key: "rules", label: "Checking your rules" },
  { key: "posts", label: "Reading recent posts" },
  { key: "email", label: "Finding email" },
];

/** Live progress (or a failed run) on a lead card. Renders nothing when idle. */
export function EnrichProgress({ id }: { id: string }) {
  const runs = useEnrichRuns();
  const err = runs.errors[id];
  if (err && !runs.running.has(id)) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <TriangleAlert className="size-3.5" />
        {friendlyError(err)}
        <details className="basis-full text-amber-800/80">
          <summary className="cursor-pointer select-none">Details</summary>
          <p className="mt-1 break-words">{err}</p>
        </details>
        <button className="ml-auto underline" onClick={() => enrichRuns.dismiss(id)}>
          Dismiss
        </button>
      </div>
    );
  }
  if (!runs.running.has(id)) return null;
  const step = runs.steps[id] ?? "queued";
  const at = STEPS.findIndex((s) => s.key === step);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
      {step === "queued" && (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Waiting to start
        </span>
      )}
      {STEPS.map((s, i) => {
        const state = step === "done" || (at >= 0 && i < at) ? "done" : i === at ? "active" : "todo";
        return (
          <span
            key={s.key}
            className={cn(
              "inline-flex items-center gap-1.5",
              state === "done" && "text-emerald-700",
              state === "active" && "font-medium text-foreground",
              state === "todo" && "text-muted-foreground/60",
            )}
          >
            {state === "done" ? <Check className="size-3.5" /> : state === "active" ? <Loader2 className="size-3.5 animate-spin" /> : <CircleDashed className="size-3.5" />}
            {s.label}
          </span>
        );
      })}
    </div>
  );
}
