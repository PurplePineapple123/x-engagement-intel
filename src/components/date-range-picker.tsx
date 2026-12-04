"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** yyyy-mm-dd in local time. */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** "Nov 1 – Dec 3" (year shown only when it isn't this year). */
export function formatRange(from: string, to: string) {
  const thisYear = new Date().getFullYear();
  const fmt = (s: string) => {
    const d = parse(s);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === thisYear ? {} : { year: "numeric" }) });
  };
  if (from && to) return from === to ? fmt(from) : `${fmt(from)} – ${fmt(to)}`;
  if (from) return `Since ${fmt(from)}`;
  if (to) return `Until ${fmt(to)}`;
  return "Custom";
}

function presets() {
  const today = new Date();
  const t = iso(today);
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const lastMonthStart = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const lastMonthEnd = new Date(today.getFullYear(), today.getMonth(), 0);
  return [
    { label: "Today", from: t, to: t },
    { label: "Yesterday", from: iso(addDays(today, -1)), to: iso(addDays(today, -1)) },
    { label: "Last 14 days", from: iso(addDays(today, -13)), to: t },
    { label: "This month", from: iso(monthStart), to: t },
    { label: "Last month", from: iso(lastMonthStart), to: iso(lastMonthEnd) },
    { label: "Last 6 months", from: iso(new Date(today.getFullYear(), today.getMonth() - 6, today.getDate())), to: t },
    { label: "This year", from: iso(new Date(today.getFullYear(), 0, 1)), to: t },
  ];
}

function Month({
  year,
  month,
  from,
  to,
  hover,
  onPick,
  onHover,
}: {
  year: number;
  month: number;
  from: string;
  to: string;
  hover: string;
  onPick: (d: string) => void;
  onHover: (d: string) => void;
}) {
  const first = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const today = iso(new Date());
  // While picking the end date, preview the range up to the hovered day.
  const end = to || (from && hover && hover >= from ? hover : "");
  const cells: (string | null)[] = [...Array(first.getDay()).fill(null), ...Array.from({ length: days }, (_, i) => iso(new Date(year, month, i + 1)))];
  return (
    <div className="w-[224px]">
      <div className="mb-2 text-center text-sm font-medium">{first.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
      <div className="grid grid-cols-7 text-center text-[11px] text-muted-foreground">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1">
            {w}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7" onMouseLeave={() => onHover("")}>
        {cells.map((d, i) => {
          if (!d) return <div key={`b${i}`} />;
          const isStart = d === from;
          const isEnd = d === end;
          const inRange = from && end && d > from && d < end;
          const future = d > today;
          return (
            <div key={d} className={cn("py-0.5", inRange && "bg-muted", isStart && end && end !== from && "rounded-l-md bg-muted", isEnd && from && end !== from && "rounded-r-md bg-muted")}>
              <button
                type="button"
                disabled={future}
                onClick={() => onPick(d)}
                onMouseEnter={() => onHover(d)}
                className={cn(
                  "mx-auto flex size-8 items-center justify-center rounded-md text-[13px] tabular-nums transition-colors",
                  isStart || isEnd ? "bg-foreground font-medium text-background" : "hover:bg-accent",
                  d === today && !(isStart || isEnd) && "font-semibold text-sky-600",
                  future && "cursor-not-allowed text-muted-foreground/40 hover:bg-transparent",
                )}
              >
                {Number(d.slice(8))}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Popover with quick presets and a two-month calendar. Click a start day, then an end day; Apply commits.
 * Anchored under its trigger so the toolbar never shifts.
 */
export function DateRangePicker({
  from,
  to,
  open,
  onClose,
  onApply,
}: {
  from: string;
  to: string;
  open: boolean;
  onClose: () => void;
  onApply: (from: string, to: string) => void;
}) {
  const [a, setA] = useState(from);
  const [b, setB] = useState(to);
  const [hover, setHover] = useState("");
  const base = to ? parse(to) : new Date();
  const [view, setView] = useState(() => new Date(base.getFullYear(), base.getMonth() - 1, 1));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-range-trigger]")) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, onClose]);

  if (!open) return null;
  const pick = (d: string) => {
    if (!a || b || d < a) {
      setA(d);
      setB("");
    } else setB(d);
  };
  const next = new Date(view.getFullYear(), view.getMonth() + 1, 1);
  const thisMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const canNext = next < thisMonth;

  return (
    <div ref={ref} className="absolute left-0 top-full z-30 mt-2 flex overflow-hidden rounded-xl border border-border bg-card text-sm shadow-xl">
      <div className="flex w-36 flex-col gap-0.5 border-r border-border bg-muted/30 p-2">
        {presets().map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => onApply(p.from, p.to)}
            className={cn("rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-accent", a === p.from && b === p.to && "bg-accent font-medium")}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="p-3">
        <div className="relative flex gap-5">
          <button type="button" aria-label="Previous month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))} className="absolute left-0 top-0 rounded-md p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Next month" disabled={!canNext} onClick={() => setView(next)} className="absolute right-0 top-0 rounded-md p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-30">
            <ChevronRight className="size-4" />
          </button>
          <Month year={view.getFullYear()} month={view.getMonth()} from={a} to={b} hover={hover} onPick={pick} onHover={setHover} />
          <Month year={next.getFullYear()} month={next.getMonth()} from={a} to={b} hover={hover} onPick={pick} onHover={setHover} />
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
          <span className="text-[13px] text-muted-foreground">{a ? formatRange(a, b || a) : "Pick a start date"}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button size="sm" disabled={!a} onClick={() => onApply(a, b || a)}>
              Apply
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
