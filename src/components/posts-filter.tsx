"use client";

import { useCallback, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDownUp, CalendarRange } from "lucide-react";
import { DateRangePicker, formatRange } from "@/components/date-range-picker";
import { cn } from "@/lib/utils";

export const DATE_PRESETS = [
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "all", label: "All time" },
  { value: "custom", label: "Custom" },
] as const;

export const POST_SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "oldest", label: "Oldest first" },
  { value: "engagement", label: "Most engagement" },
  { value: "replies", label: "Most replies" },
  { value: "reposts", label: "Most reposts" },
  { value: "likes", label: "Most likes" },
  { value: "views", label: "Most views" },
  { value: "leads", label: "Most leads" },
  { value: "qualified", label: "Most qualified leads" },
  { value: "maybe", label: "Most maybe leads" },
] as const;

/** Date range + sort for the posts list. State lives in the URL so it survives reloads and can be shared. */
export function PostsFilter({ range, from, to, sort, dir = "desc", shown, total, bare }: { range: string; from: string; to: string; sort: string; dir?: "asc" | "desc"; shown: number; total: number; /** Inside another toolbar row: no margin, fills the rest of it. */ bare?: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === "") next.delete(k);
      else next.set(k, v);
    }
    router.replace(`${path}?${next.toString()}`, { scroll: false });
  };
  const [picking, setPicking] = useState(false);
  const close = useCallback(() => setPicking(false), []);
  return (
    <div className={bare ? "flex min-w-0 flex-1 basis-full flex-wrap items-center gap-2 lg:basis-auto" : "mb-3 flex flex-wrap items-center gap-2"}>
      <div className="relative max-w-full">
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-border bg-card text-[13px] whitespace-nowrap [scrollbar-width:none]">
          {DATE_PRESETS.map((p) =>
            p.value === "custom" ? (
              <button
                key={p.value}
                type="button"
                data-range-trigger
                onClick={() => setPicking((o) => !o)}
                aria-expanded={picking}
                className={cn(
                  "inline-flex items-center gap-1.5 px-2.5 py-1.5",
                  range === "custom" ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <CalendarRange className="size-3.5" />
                {range === "custom" ? formatRange(from, to) : p.label}
              </button>
            ) : (
              <button
                key={p.value}
                type="button"
                onClick={() => set({ range: p.value, from: null, to: null })}
                className={cn(
                  "border-r border-border px-2.5 py-1.5",
                  range === p.value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ),
          )}
        </div>
        <DateRangePicker
          key={`${from}|${to}|${picking}`}
          open={picking}
          from={from}
          to={to}
          onClose={close}
          onApply={(f, t) => {
            setPicking(false);
            set({ range: "custom", from: f, to: t });
          }}
        />
      </div>
      <span className="text-xs text-muted-foreground tabular-nums">
        {shown === total ? `${total} posts` : `${shown} of ${total} posts`}
      </span>
      <label className="relative ml-auto inline-flex items-center">
        <ArrowDownUp className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
        <select
          value={sort}
          onChange={(e) => set({ sort: e.target.value === "newest" ? null : e.target.value, dir: null })}
          aria-label="Sort posts"
          className="h-8 rounded-lg border border-border bg-card pr-2 pl-8 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
        >
          {POST_SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.value === sort && dir === "asc" ? s.label.replace("Most", "Fewest") : s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
