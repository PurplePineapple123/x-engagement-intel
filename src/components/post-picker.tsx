"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { Avatar } from "@/components/avatar";
import { cn } from "@/lib/utils";

export interface PickerPost {
  id: string;
  /** Short label for tags ("“Absolutely terrible take…”"). */
  label: string;
  text?: string;
  author?: string;
  avatar?: string | null;
  date?: string;
  competitor?: boolean;
  leads: number;
  qualified: number;
}

const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

/**
 * The Post filter: a button that opens a searchable list of scanned posts, grouped into your posts and
 * competitors', each with its author, date, a two-line snippet and how many leads it brought. Pick any number.
 */
export function PostPicker({ posts, value, onChange }: { posts: PickerPost[]; value: string[]; onChange: (ids: string[]) => void }) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const search = useRef<HTMLInputElement>(null);
  // The panel is placed after it mounts, so focus the search box once it's on screen.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => search.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [open]);
  const picked = new Set(value);
  const toggle = (id: string) => onChange(picked.has(id) ? value.filter((v) => v !== id) : [...value, id]);
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const hit = (p: PickerPost) => !needle || `${p.text ?? p.label} ${p.author ?? ""}`.toLowerCase().includes(needle);
    const byDate = (a: PickerPost, b: PickerPost) => (b.date ?? "").localeCompare(a.date ?? "");
    return [
      { title: "Your posts", items: posts.filter((p) => !p.competitor && hit(p)).sort(byDate) },
      { title: "Competitors", items: posts.filter((p) => p.competitor && hit(p)).sort(byDate) },
    ].filter((g) => g.items.length);
  }, [posts, q]);
  const summary = value.length === 0 ? "Any post" : value.length === 1 ? (posts.find((p) => p.id === value[0])?.label ?? "1 post") : `${value.length} posts`;

  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-2 rounded-md border border-border bg-card px-2.5 text-left text-[13px] hover:bg-muted/40"
      >
        <span className={cn("min-w-0 flex-1 truncate", !value.length && "text-muted-foreground")}>{summary}</span>
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} className="flex max-h-[min(480px,70vh)] w-[400px] flex-col rounded-xl border border-border bg-card shadow-xl">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" />
          <input
            ref={search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search posts"
            className="h-10 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          />
          {q && (
            <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {groups.length === 0 && <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">No posts match.</p>}
          {groups.map((g) => (
            <div key={g.title}>
              <div className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g.title}</div>
              {g.items.map((p) => {
                const on = picked.has(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(p.id)}
                    className={cn("flex w-full items-start gap-2.5 px-3 py-2 text-left hover:bg-muted/60", on && "bg-muted/40")}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border",
                        on ? "border-foreground bg-foreground text-background" : "border-border bg-card",
                      )}
                    >
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                        {p.author && <Avatar src={p.avatar ?? null} name={p.author} size={16} />}
                        {p.author && <span className="truncate font-medium text-foreground/80">@{p.author}</span>}
                        {p.date && <span className="shrink-0">· {day(p.date)}</span>}
                        <span className="ml-auto shrink-0 tabular-nums">
                          {p.leads} {p.leads === 1 ? "lead" : "leads"}
                          {p.qualified > 0 && <span className="text-emerald-700"> · {p.qualified} qualified</span>}
                        </span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-foreground">{p.text ?? p.label}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-[13px]">
          <span className="text-muted-foreground">{value.length ? `${value.length} selected` : "Leads from any post"}</span>
          {value.length > 0 && (
            <button type="button" onClick={() => onChange([])} className="text-muted-foreground hover:text-foreground hover:underline">
              Clear
            </button>
          )}
          <button type="button" onClick={() => setOpen(false)} className="ml-auto h-7 rounded-md bg-foreground px-3 text-[12px] font-medium text-background hover:bg-foreground/85">
            Done
          </button>
        </div>
      </Popover>
    </>
  );
}
