"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
}

/** Enrich one or more leads: first click shows the worst-case cost, second click runs it. */
export function EnrichButton({ ids, config, label = "Enrich", size = "sm" }: { ids: string[]; config: EnrichConfig; label?: string; size?: "sm" | "xs" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const n = Math.min(ids.length, 25);
  const total = config.estimate.total * n;
  const over = total > config.remaining;
  return (
    <div className="relative inline-block">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!n}
        className={cn(
          "inline-flex items-center gap-1 rounded-md border border-border bg-background text-muted-foreground hover:text-foreground disabled:opacity-40",
          size === "xs" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
        )}
      >
        <Sparkles className="size-3.5" />
        {label}
      </button>
      {open && (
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
          {msg && <div className="mb-2 text-rose-600">{msg}</div>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={pending || over || Boolean(config.blocked)}
              onClick={() =>
                start(async () => {
                  const r = await enrichAction(ids.slice(0, 25));
                  if (r.ok) {
                    setOpen(false);
                    router.refresh();
                  } else setMsg(r.error);
                })
              }
            >
              {pending ? "Enriching…" : "Confirm and run"}
            </Button>
          </div>
        </div>
      )}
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
  return (
    <div className="mt-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded border px-1.5 py-0.5 text-xs font-medium", s.cls)}>{s.label}</span>
        {e.status !== "no_website" && e.status !== "error" && (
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
