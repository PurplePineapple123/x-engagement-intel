"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { cn, compact } from "@/lib/utils";
import type { AccountHit } from "@/lib/data";
import { Avatar } from "./avatar";

type Result = { known: AccountHit[]; x: AccountHit[] | null; xError?: string };
type Shown = Result & { q: string };

const KNOWN_DELAY = 150;
const X_DELAY = 500;
const FROM_LABEL: Record<AccountHit["from"], string | null> = { suggested: "Suggested", lead: "Lead", follower: "Follower", x: null };

/** The same cleanup the server does, so the client cache keys match what X is asked. */
function norm(v: string) {
  const t = v.trim();
  const h = /^(@|https?:\/\/|(www\.)?(x|twitter)\.com\/)/i.test(t)
    ? t.replace(/^@/, "").replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//i, "").split(/[/?#]/)[0]
    : t;
  return h.replace(/[^A-Za-z0-9_' ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 50).toLowerCase();
}

/**
 * Handle box with a live account search under it. Accounts the app already knows show at once and free;
 * X's user search follows after a short pause ($0.01 per account returned, repeats within the UTC day free).
 * Picking a row fills the box with its @handle and calls onPick. Enter with no row highlighted submits the form.
 */
export function AccountSearch(props: {
  value: string;
  onChange: (v: string) => void;
  onPick?: (hit: AccountHit) => void;
  placeholder: string;
  className?: string;
  /** Live mode shows the X cost line; synthetic says it isn't billed. */
  live: boolean;
  autoFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [res, setRes] = useState<Shown | null>(null);
  const [xLoading, setXLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const cache = useRef(new Map<string, Result>());
  const box = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const listId = useId();
  const query = norm(props.value);

  useEffect(() => {
    if (query.length < 2 || picked === query) return;
    const hit = cache.current.get(query);
    if (hit) {
      // Already asked X for this text: show it again without another billed search.
      const t = setTimeout(() => setRes({ ...hit, q: query }), 0);
      return () => clearTimeout(t);
    }
    const ctl = new AbortController();
    const get = (x: boolean) =>
      fetch(`/api/competitors/search?q=${encodeURIComponent(query)}&x=${x ? 1 : 0}`, { signal: ctl.signal }).then((r) => (r.ok ? (r.json() as Promise<Result>) : null));
    const t1 = setTimeout(() => {
      get(false)
        .then((r) => r && setRes((prev) => (prev?.q === query && prev.x ? prev : { q: query, known: r.known, x: null })))
        .catch(() => {});
    }, KNOWN_DELAY);
    const t2 = setTimeout(() => {
      setXLoading(true);
      get(true)
        .then((r) => {
          if (!r) return;
          cache.current.set(query, r);
          setRes({ ...r, q: query });
        })
        .catch(() => {})
        .finally(() => !ctl.signal.aborted && setXLoading(false));
    }, X_DELAY);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      ctl.abort();
      setXLoading(false);
    };
  }, [query, picked]);

  // Click outside closes.
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const rows = [...(res?.known ?? []), ...(res?.x ?? [])];
  const pick = (h: AccountHit) => {
    if (h.tracked || h.protected) return;
    setPicked(h.username.toLowerCase());
    props.onChange(`@${h.username}`);
    setOpen(false);
    setActive(-1);
    props.onPick?.(h);
  };
  const show = open && query.length >= 2 && picked !== query;

  const row = (h: AccountHit, i: number) => {
    const off = h.tracked || h.protected;
    const tag = h.tracked ? "Tracked" : h.protected ? "Protected" : FROM_LABEL[h.from];
    return (
      <button
        key={`${h.from}:${h.username}`}
        type="button"
        role="option"
        aria-selected={active === i}
        aria-disabled={off}
        onMouseDown={(e) => e.preventDefault()}
        onMouseEnter={() => setActive(i)}
        onClick={() => pick(h)}
        className={cn("flex w-full items-center gap-2.5 px-3 py-1.5 text-left", off ? "cursor-default opacity-55" : active === i ? "bg-muted" : "hover:bg-muted")}
      >
        <Avatar src={h.avatar_url} name={h.username} size={28} />
        <span className="min-w-0 flex-1 leading-tight">
          <span className="flex items-center gap-1">
            <span className="truncate text-[13px] font-medium">{h.name || h.username}</span>
            {h.verified && <VerifiedMark />}
          </span>
          <span className="block truncate text-[12px] text-muted-foreground">
            @{h.username}
            {h.followers != null && ` · ${compact(h.followers)} followers`}
          </span>
        </span>
        {tag && <span className="shrink-0 rounded bg-muted px-1.5 py-px text-[10px] font-medium text-muted-foreground">{tag}</span>}
      </button>
    );
  };

  const known = res?.known ?? [];
  const xs = res?.x ?? [];
  return (
    <div ref={box} className={cn("relative", props.className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <input
        value={props.value}
        autoFocus={props.autoFocus}
        onChange={(e) => {
          setPicked(null);
          props.onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!rows.length) return;
            setActive((a) => (e.key === "ArrowDown" ? Math.min(a + 1, rows.length - 1) : Math.max(a - 1, -1)));
          } else if (e.key === "Enter" && active >= 0 && rows[active]) {
            e.preventDefault();
            pick(rows[active]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder={props.placeholder}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        className="flex h-full w-full rounded-md border border-border bg-card py-1 pl-8 pr-3 text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {show && (res || xLoading) && (
        <div id={listId} role="listbox" className="absolute left-0 top-full z-50 mt-1 w-[340px] max-w-[90vw] overflow-hidden rounded-xl border border-border bg-card py-1 shadow-lg">
          {known.length > 0 && (
            <>
              <div className="px-3 pb-0.5 pt-1 text-[11px] font-medium text-muted-foreground">Already in your app</div>
              {known.map((h, i) => row(h, i))}
            </>
          )}
          <div className={cn("flex items-center justify-between px-3 pb-0.5 pt-1 text-[11px] font-medium text-muted-foreground", known.length > 0 && "mt-1 border-t border-border pt-1.5")}>
            <span>On X</span>
            {xLoading && (
              <span className="flex items-center gap-1 font-normal">
                <Loader2 className="size-3 animate-spin" /> Searching…
              </span>
            )}
          </div>
          {xs.map((h, i) => row(h, known.length + i))}
          {!xLoading && res?.x && xs.length === 0 && (
            <p className="px-3 py-1.5 text-[12px] text-muted-foreground">{res.xError ?? "No other accounts match. Press Enter to look up the exact handle."}</p>
          )}
          <p className="mt-1 border-t border-border px-3 pb-0.5 pt-1.5 text-[11px] text-muted-foreground">
            {props.live ? "X search: $0.01 per account shown (≤ $0.05 a search), repeats today free. Accounts already in your app are free." : "Synthetic mode: not billed."}
          </p>
        </div>
      )}
    </div>
  );
}

function VerifiedMark() {
  return (
    <svg viewBox="0 0 22 22" className="size-3.5 shrink-0 fill-sky-500" aria-label="Verified">
      <path d="M20.4 11c0-1.3-.8-2.5-2-3 .4-1.3.1-2.7-.8-3.6-.9-.9-2.3-1.2-3.6-.8-.5-1.2-1.7-2-3-2s-2.5.8-3 2c-1.3-.4-2.7-.1-3.6.8-.9.9-1.2 2.3-.8 3.6-1.2.5-2 1.7-2 3s.8 2.5 2 3c-.4 1.3-.1 2.7.8 3.6.9.9 2.3 1.2 3.6.8.5 1.2 1.7 2 3 2s2.5-.8 3-2c1.3.4 2.7.1 3.6-.8.9-.9 1.2-2.3.8-3.6 1.2-.5 2-1.7 2-3zm-10.8 4.3-3.7-3.7 1.4-1.4 2.3 2.3 4.9-5.2 1.5 1.3-6.4 6.7z" />
    </svg>
  );
}
