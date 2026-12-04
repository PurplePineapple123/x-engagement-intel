"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Plus, RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { control } from "@/components/ui/control";
import { addSuggestionAction, dismissSuggestionAction, findCompetitorsAction, trackSuggestionsAction } from "@/app/actions";
import type { CompetitorSuggestion } from "@/lib/competitor-ai";
import { cn, compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { AccountSearch } from "./account-search";

/** Groups suggestions by company, in the order Claude gave them. */
function byCompany(list: CompetitorSuggestion[]) {
  const groups = new Map<string, CompetitorSuggestion[]>();
  for (const s of list) groups.set(s.company, [...(groups.get(s.company) ?? []), s]);
  return [...groups];
}

/**
 * Suggested competitor accounts with a checkbox each (all on to start), grouped by company, plus a box to
 * add a handle the AI missed. The parent owns the selection so it can put the Track button where it fits.
 */
export function CompetitorPicker(props: {
  suggestions: CompetitorSuggestion[];
  onChange: (next: CompetitorSuggestion[]) => void;
  selected: Set<number>;
  onSelect: (next: Set<number>) => void;
  /** Cost of one manual lookup, shown under the add box. */
  addNote: string;
  /** Hide the add box (the Competitors page has its own). */
  hideAdd?: boolean;
  /** Show the × that hides a suggestion for good (Competitors page). */
  dismissable?: boolean;
  /** Live mode: the add box's search shows X costs. */
  live?: boolean;
}) {
  const [handle, setHandle] = useState("");
  const [company, setCompany] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const open = props.suggestions.filter((s) => !s.tracked);
  const toggle = (id: number) => {
    const next = new Set(props.selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    props.onSelect(next);
  };

  const add = () =>
    start(async () => {
      setErr(null);
      const r = await addSuggestionAction(handle, company);
      if (!r.ok) return setErr(r.error);
      const fresh = r.suggestions.find((s) => !props.suggestions.some((o) => o.id === s.id) && !s.tracked);
      props.onChange(r.suggestions);
      if (fresh) props.onSelect(new Set([...props.selected, fresh.id]));
      setHandle("");
      setCompany("");
    });

  return (
    <div>
      {open.length > 0 && (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border">
          {byCompany(open).map(([name, items]) => (
            <section key={name} className="px-3.5 py-2.5">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold">{name}</span>
                {items[0].company_website && <span className="truncate text-[11px] text-muted-foreground">{items[0].company_website.replace(/^https?:\/\/(www\.)?/, "")}</span>}
              </div>
              {items[0].why && <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{items[0].why}</p>}
              <div className="mt-2 space-y-1">
                {items.map((s) => {
                  const on = props.selected.has(s.id);
                  return (
                    <div key={s.id} className="group flex items-center gap-2.5">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`Track @${s.username}`}
                        onClick={() => toggle(s.id)}
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                          on ? "border-foreground bg-foreground text-background" : "border-border bg-card hover:border-foreground/50",
                        )}
                      >
                        {on && <Check className="size-3" strokeWidth={3} />}
                      </button>
                      <button type="button" onClick={() => toggle(s.id)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                        <Avatar src={s.avatar_url} name={s.username} size={28} />
                        <span className="min-w-0 leading-tight">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[13px] font-medium">{s.name ?? s.username}</span>
                            <span className="shrink-0 rounded bg-muted px-1 py-px text-[10px] font-medium text-muted-foreground">{s.role === "founder" ? "Founder" : "Brand"}</span>
                          </span>
                          <span className="block truncate text-[12px] text-muted-foreground">
                            @{s.username}
                            {s.followers != null && ` · ${compact(s.followers)} followers`}
                            {!s.verified && " · not checked on X yet"}
                          </span>
                        </span>
                      </button>
                      <a
                        href={`https://x.com/${s.username}`}
                        target="_blank"
                        rel="noreferrer"
                        className="shrink-0 text-[11px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                        title="Check the account on X"
                      >
                        View
                      </a>
                      {props.dismissable && (
                        <button
                          type="button"
                          title="Not a competitor: hide it"
                          onClick={() =>
                            start(async () => {
                              await dismissSuggestionAction(s.id);
                              props.onChange(props.suggestions.filter((o) => o.id !== s.id));
                            })
                          }
                          className="shrink-0 rounded p-0.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground"
                        >
                          <X className="size-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {!props.hideAdd && (
        <>
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (handle.trim()) add();
            }}
          >
            <AccountSearch
              value={handle}
              onChange={setHandle}
              placeholder={open.length ? "Missing one? Search or @handle" : "Search accounts or @handle"}
              live={Boolean(props.live)}
              className="h-8 min-w-0 flex-1 [&_input]:text-[13px]"
            />
            <Input value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Company (optional)" className="h-8 w-36 text-[13px]" />
            <button type="submit" className={control} disabled={pending || !handle.trim()}>
              {pending ? <Loader2 className="animate-spin" /> : <Plus />} Add
            </button>
          </form>
          {err ? <p className="mt-1.5 text-[12px] text-rose-600">{err}</p> : <p className="mt-1.5 text-[11px] text-muted-foreground">{props.addNote}</p>}
        </>
      )}
    </div>
  );
}

/** Competitors page: untracked suggestions in a card with one Track button, or a button to ask for some. */
export function CompetitorSuggestions(props: { suggestions: CompetitorSuggestion[]; findNote: string | null; lookupNote: string }) {
  const router = useRouter();
  const [list, setList] = useState(props.suggestions);
  const [selected, setSelected] = useState<Set<number>>(new Set(props.suggestions.filter((s) => !s.tracked).map((s) => s.id)));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const [finding, startFind] = useTransition();
  const open = list.filter((s) => !s.tracked);
  // Server data changed (a new search, or tracked elsewhere): start from it again.
  const [seen, setSeen] = useState(props.suggestions);
  if (seen !== props.suggestions) {
    setSeen(props.suggestions);
    setList(props.suggestions);
    setSelected(new Set(props.suggestions.filter((s) => !s.tracked).map((s) => s.id)));
  }

  const find = () =>
    startFind(async () => {
      setMsg(null);
      const r = await findCompetitorsAction();
      setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
      router.refresh();
    });

  if (!open.length) {
    if (!props.findNote) return null;
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" className={control} onClick={find} disabled={finding} title={props.findNote}>
          {finding ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {finding ? "Finding competitors…" : "Suggest with AI"}
        </button>
        <span className={cn("max-w-64 text-right text-[11px]", msg && !msg.ok ? "text-rose-600" : "text-muted-foreground")}>{msg?.text ?? props.findNote}</span>
      </div>
    );
  }

  return (
    <section className="mb-4 rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <Sparkles className="size-4 text-muted-foreground" /> Suggested competitors
          </h2>
          <p className="mt-0.5 text-[12px] text-muted-foreground">
            Found from your website and X profile. Untick any that aren&apos;t rivals. Tracking is free; posts load when you ask.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {props.findNote && (
            <button type="button" className={control} onClick={find} disabled={finding || pending} title={props.findNote}>
              {finding ? <Loader2 className="animate-spin" /> : <RefreshCw />} Search again
            </button>
          )}
          <Button
            size="sm"
            disabled={pending || finding || selected.size === 0}
            onClick={() =>
              start(async () => {
                const r = await trackSuggestionsAction([...selected].map((id) => ({ id })));
                setMsg(r.ok ? { ok: true, text: r.message ?? "Done." } : { ok: false, text: r.error });
                router.refresh();
              })
            }
          >
            {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
            Track {selected.size || ""} selected
          </Button>
        </div>
      </div>
      <CompetitorPicker suggestions={list} onChange={setList} selected={selected} onSelect={setSelected} addNote={props.lookupNote} dismissable hideAdd />
      {msg && <p className={cn("mt-2 text-[12px]", msg.ok ? "text-emerald-700" : "text-rose-600")}>{msg.text}</p>}
    </section>
  );
}
