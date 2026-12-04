import { cn } from "@/lib/utils";

export type Verdict = "qualified" | "maybe" | "not";

export const VERDICT_STYLE: Record<Verdict, { label: string; on: string; bar: string }> = {
  qualified: { label: "Qualified", on: "bg-emerald-600 text-white border-emerald-600", bar: "bg-emerald-500" },
  maybe: { label: "Maybe", on: "bg-amber-500 text-white border-amber-500", bar: "bg-amber-400" },
  not: { label: "Not a fit", on: "bg-zinc-700 text-white border-zinc-700", bar: "bg-zinc-300" },
};

/** AI fit score as a short bar plus the number. */
export function ScoreBar({ score, verdict }: { score: number; verdict: Verdict }) {
  return (
    <div className="flex items-center gap-2" title="AI fit score">
      <div className="h-1.5 w-20 rounded-full bg-muted">
        <div className={cn("h-1.5 rounded-full", VERDICT_STYLE[verdict].bar)} style={{ width: `${score}%` }} />
      </div>
      <span className="w-6 text-right text-sm font-medium tabular-nums">{score}</span>
    </div>
  );
}

/** Qualified / Maybe / Not a fit segmented toggle. Clicking the AI's own verdict clears a correction. */
export function VerdictToggle({ value, ai, onChange }: { value: Verdict | null; ai: Verdict; onChange: (v: Verdict) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-md border border-border text-xs">
      {(Object.keys(VERDICT_STYLE) as Verdict[]).map((k) => (
        <button
          key={k}
          type="button"
          onClick={() => onChange(k)}
          title={k === ai ? "AI's verdict" : `Mark as ${VERDICT_STYLE[k].label}`}
          className={cn("border-l border-border px-2 py-1 first:border-l-0", value === k ? VERDICT_STYLE[k].on : "bg-background text-muted-foreground hover:text-foreground")}
        >
          {VERDICT_STYLE[k].label}
        </button>
      ))}
    </div>
  );
}
