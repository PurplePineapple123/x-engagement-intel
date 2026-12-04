"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type SortDir = "asc" | "desc";

/**
 * A clickable table column header: first click sorts biggest first, the next flips it.
 * Shows a faint arrow on hover, a solid one when this column is the sort.
 */
export function SortHead({
  label,
  active,
  dir,
  onSort,
  align = "right",
  tip,
  className,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onSort: () => void;
  align?: "left" | "right";
  tip?: string;
  className?: string;
}) {
  const Icon = !active ? ArrowUpDown : dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onSort}
      data-tip={tip ?? `Sort by ${label.toLowerCase()}`}
      className={cn(
        "group/sort inline-flex min-w-0 items-center gap-1 uppercase tracking-wide hover:text-foreground",
        align === "right" ? "justify-self-end text-right" : "flex-row-reverse justify-self-start",
        active && "text-foreground",
        className,
      )}
    >
      <Icon className={cn("size-3 shrink-0", active ? "opacity-100" : "opacity-0 group-hover/sort:opacity-60")} />
      <span className="truncate">{label}</span>
    </button>
  );
}

/** Next state after clicking a header: a new column starts descending; the same column flips. */
export const nextSort = <K extends string>(cur: { key: K; dir: SortDir }, key: K): { key: K; dir: SortDir } =>
  cur.key === key ? { key, dir: cur.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" };
