"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { setActiveBusinessAction } from "@/app/actions";
import type { OtherFit } from "@/lib/data";
import { BrandMark } from "./brand-switcher";
import { VERDICT_STYLE } from "./verdict";

const tipFor = (f: OtherFit) => `${VERDICT_STYLE[f.verdict].label} for ${f.name}${f.score != null && !f.corrected ? ` (${f.score})` : ""}`;

/**
 * Next to the verdict pill: a small mark for each other business that rates this person Qualified,
 * so a lead that fits your other brand isn't missed. Quiet on purpose; hover names it.
 */
export function OtherFitMarks({ fits }: { fits: OtherFit[] | null | undefined }) {
  const q = (fits ?? []).filter((f) => f.verdict === "qualified");
  if (!q.length) return null;
  return (
    <span className="inline-flex items-center gap-0.5" data-tip={q.map(tipFor).join("\n")} aria-label={q.map(tipFor).join(", ")}>
      {q.slice(0, 3).map((f) => (
        <span key={f.id} className="relative">
          <BrandMark name={f.name} size={16} />
          <span className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-emerald-500 ring-1 ring-white" />
        </span>
      ))}
    </span>
  );
}

/** In the quick view: how each of your other businesses rates this person. Clicking one switches to it. */
export function OtherFitsList({ fits }: { fits: OtherFit[] | null | undefined }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<number | null>(null);
  if (!fits?.length) return null;
  return (
    <div className="mt-3">
      <div className="mb-1 text-[11px] font-medium text-muted-foreground">Your other businesses</div>
      <div className="divide-y divide-border/70 rounded-lg ring-1 ring-border ring-inset">
        {fits.map((f) => {
          const s = VERDICT_STYLE[f.verdict];
          return (
            <button
              key={f.id}
              type="button"
              disabled={pending}
              onClick={() => {
                setTarget(f.id);
                start(async () => {
                  const r = await setActiveBusinessAction(f.id);
                  if (r.ok) router.refresh();
                });
              }}
              title={`Switch to ${f.name}`}
              className="flex w-full items-start gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-muted/50 disabled:opacity-60"
            >
              {pending && target === f.id ? <Loader2 className="mt-px size-4 animate-spin text-muted-foreground" /> : <BrandMark name={f.name} size={16} />}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate font-medium text-foreground/85">{f.name}</span>
                  <span className={cn("inline-flex items-center gap-1 rounded px-1 text-[11px] font-medium ring-1 ring-inset", s.pill)}>
                    <span className={cn("size-1.5 rounded-full", s.dot)} />
                    {s.label}
                    {f.score != null && !f.corrected && <span className="tabular-nums opacity-60">{f.score}</span>}
                  </span>
                </span>
                {f.reason && <span className="mt-0.5 line-clamp-2 block text-muted-foreground">{f.reason}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
