"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ArrowDownUp, Check, CheckCheck, ChevronDown, ExternalLink, EyeOff, Heart, MessageCircle, Quote, Repeat2, RotateCcw, Search, Sparkles, UserPlus, X } from "lucide-react";
import { Avatar } from "./avatar";
import { cn, compact } from "@/lib/utils";
import { control } from "@/components/ui/control";
import { Popover } from "@/components/ui/popover";
import { markLeadsSeenAction, removeLeadsAction, restoreLeadsAction, userVerdictAction } from "@/app/actions";
import type { AudienceItem } from "./audience-table";
import { decodeEntities, domainOf, tweetText, websiteFor } from "@/lib/web";
import { RichText } from "./x-post-card";
import { activeFilterCount, LeadFilters, NO_FILTERS, type LeadFilterState } from "./lead-filters";
import { EnrichButton, EnrichmentResult, EnrichProgress, type EnrichConfig, type EnrichmentView } from "./enrich";
import { LeadDrawer, loadTrail } from "./lead-drawer";
import { CsvButton, writeHref } from "./reach";
import { useRefreshOnEnrich } from "./enrich-runs";
import { ICON_BUTTON, OpenOnX, Tip, VerdictMenu, verdictForKey, type Verdict } from "./verdict";

const FILTERS: { value: Verdict | "unscored"; label: string; dot: string }[] = [
  { value: "qualified", label: "Qualified", dot: "bg-emerald-500" },
  { value: "maybe", label: "Maybe", dot: "bg-amber-400" },
  { value: "not", label: "Not a fit", dot: "bg-zinc-400" },
  { value: "unscored", label: "Not scored", dot: "bg-zinc-200" },
];

// Soft tinted pills so signals stand out without shouting; colours follow X's own (reply blue, repost green, like pink).
const ENGAGEMENT: Record<string, { icon: typeof Heart; label: string; pill: string }> = {
  follow: { icon: UserPlus, label: "Followed you", pill: "bg-amber-50 text-amber-800 ring-amber-200" },
  reply: { icon: MessageCircle, label: "Replied", pill: "bg-sky-50 text-sky-700 ring-sky-200" },
  quote: { icon: Quote, label: "Quoted", pill: "bg-violet-50 text-violet-700 ring-violet-200" },
  repost: { icon: Repeat2, label: "Reposted", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  like: { icon: Heart, label: "Liked", pill: "bg-rose-50 text-rose-700 ring-rose-200" },
};
const ENGAGEMENT_ORDER = ["follow", "reply", "quote", "repost", "like"];

const DAY = 86_400_000;
/** A follow counts as new when a check saw it appear (not one of the followers there when tracking began). */
const newFollowAt = (r: AudienceItem) => (r.followed_at && !r.follow_baseline ? new Date(r.followed_at).getTime() : null);
const shortDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const verdictOf = (r: AudienceItem) => (r.user_verdict ?? r.ai_verdict) as Verdict | null;

/** The lead list: one card per person, sorted by score, filtered by verdict tab. */
const enrichmentOf = (r: AudienceItem): EnrichmentView | null => {
  try {
    return r.enrichment ? (JSON.parse(r.enrichment) as EnrichmentView) : null;
  } catch {
    return null;
  }
};

/** How many distinct signals a person gave: each engagement type plus each extra post they engaged with. */
const signalsOf = (r: AudienceItem) => {
  const types = r.types ? r.types.split(",").length : 0;
  const posts = r.post_ids ? r.post_ids.split(",").length : 0;
  return types + Math.max(0, posts - 1);
};
const FIT_RANK: Record<string, number> = { qualified: 3, maybe: 2, not: 1 };
const fitKey = (r: AudienceItem) => {
  const v = verdictOf(r);
  // A manual correction outranks the AI score; within a verdict, the higher AI score first.
  return (v ? FIT_RANK[v] : 0) * 1000 + (r.ai_score ?? -1);
};
const byNum = (f: (r: AudienceItem) => number | null | undefined, dir: 1 | -1) => (a: AudienceItem, b: AudienceItem) => {
  const x = f(a);
  const y = f(b);
  if (x == null && y == null) return 0;
  if (x == null) return 1;
  if (y == null) return -1;
  return dir * (x - y);
};

const SORTS = {
  fit: { label: "Best fit", cmp: byNum(fitKey, -1) },
  followers: { label: "Most followers", cmp: byNum((r) => r.followers, -1) },
  followers_asc: { label: "Fewest followers", cmp: byNum((r) => r.followers, 1) },
  signals: { label: "Most engaged", cmp: byNum(signalsOf, -1) },
  wrote: { label: "Wrote something first", cmp: byNum((r) => (/reply|quote/.test(r.types) ? 1 : 0), -1) },
  followed: { label: "Newest followers", cmp: byNum((r) => (r.followed_at ? (newFollowAt(r) ?? 0) : null), -1) },
  enrichment: { label: "Enrichment score", cmp: byNum((r) => enrichmentOf(r)?.total_score, -1) },
  newest: { label: "Newest first", cmp: byNum((r) => (r.last_found_at ? Date.parse(r.last_found_at) : null), -1) },
  name: { label: "Name A–Z", cmp: (a: AudienceItem, b: AudienceItem) => (a.name ?? a.username).localeCompare(b.name ?? b.username) },
} as const;
export type SortKey = keyof typeof SORTS;

/** The New view: people the app found since your last check, or in the last day / week. */
type FreshMode = "seen" | "24h" | "7d";
const FRESH_LABEL: Record<FreshMode, string> = { seen: "Since last check", "24h": "Last 24h", "7d": "Last 7 days" };
/** since: your last "Mark all seen"; now: when the page was rendered (server time, so counts match on hydration). */
export interface FreshConfig {
  since: string;
  now: string;
}
const freshCutoff = (mode: FreshMode, f: FreshConfig) =>
  mode === "seen" ? f.since : new Date(Date.parse(f.now) - (mode === "24h" ? 1 : 7) * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
/** Found anything from them after the cutoff (a new person, or a known person on another post). */
const isFresh = (r: AudienceItem, cutoff: string) => (r.last_found_at ?? "") > cutoff;

/** The extra filters from the Filters panel. */
function passes(r: AudienceItem, f: LeadFilterState) {
  if (f.minFollowers > 0 && (r.followers ?? 0) < f.minFollowers) return false;
  if (f.maxFollowers != null && (r.followers == null || r.followers > f.maxFollowers)) return false;
  if (f.minScore > 0 && (r.ai_score ?? -1) < f.minScore) return false;
  const types = r.types ? r.types.split(",") : [];
  if (f.signals.length && !f.signals.some((s) => types.includes(s))) return false;
  const posts = r.post_ids ? r.post_ids.split(",") : [];
  if (f.multiPost && posts.length < 2) return false;
  if (f.post && !posts.includes(f.post)) return false;
  if (f.website && !websiteFor(r)) return false;
  const followed = f.followed ?? "any";
  if (followed === "yes" && !r.followed_at) return false;
  if ((followed === "7" || followed === "30") && !((newFollowAt(r) ?? 0) >= Date.now() - Number(followed) * DAY)) return false;
  const e = enrichmentOf(r);
  if (f.email && !e?.email) return false;
  if (f.enrichment === "enriched" && !e) return false;
  if (f.enrichment === "not" && e) return false;
  if (f.enrichment === "passed" && e?.status !== "passed") return false;
  return true;
}

export function LeadList({
  items,
  postLabels,
  enrich,
  initialSort = "fit",
  initialFilters,
  fresh,
  view = "active",
  removedCount = 0,
  initialQuery,
}: {
  items: AudienceItem[];
  postLabels?: Record<string, string>;
  enrich?: EnrichConfig;
  initialSort?: SortKey;
  initialFilters?: Partial<LeadFilterState>;
  fresh?: FreshConfig;
  /** "removed" lists the leads you removed, with Restore instead of Remove. */
  view?: "active" | "removed";
  /** How many leads are removed (shown as a link to the Removed view). */
  removedCount?: number;
  /** Search text from the top bar (?q=); wins over the remembered search. */
  initialQuery?: string;
}) {
  const [, start] = useTransition();
  const removedView = view === "removed";
  const [optimistic, apply] = useOptimistic(items, (state: AudienceItem[], p: { id: string; verdict: string | null }) =>
    state.map((r) => (r.account_id === p.id ? { ...r, user_verdict: p.verdict } : r)),
  );
  // Removing (or restoring) takes people off this list straight away; the server refresh then agrees.
  const [gone, setGone] = useState<Set<string>>(new Set());
  const rows = useMemo(() => (gone.size ? optimistic.filter((r) => !gone.has(r.account_id)) : optimistic), [optimistic, gone]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  useRefreshOnEnrich();
  const [toast, setToast] = useState<{ text: string; ids: string[]; error?: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (t: { text: string; ids: string[]; error?: boolean }) => {
    setToast(t);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  };
  const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
  /** Removes (or, in the Removed view, restores) people, with Undo. */
  const act = (ids: string[], undo = false) => {
    if (!ids.length) return;
    const restoring = removedView !== undo;
    hold();
    setGone((g) => {
      const next = new Set(g);
      for (const id of ids) {
        if (undo) next.delete(id);
        else next.add(id);
      }
      return next;
    });
    setSelected((s) => (s.size ? new Set([...s].filter((id) => !ids.includes(id))) : s));
    start(async () => {
      const r = await (restoring ? restoreLeadsAction(ids) : removeLeadsAction(ids));
      if (!r.ok) {
        setGone((g) => new Set([...g].filter((id) => !ids.includes(id))));
        showToast({ text: "Couldn't save that. Try again.", ids: [], error: true });
      } else if (!undo) {
        showToast({ text: `${restoring ? "Restored" : "Removed"} ${people(ids.length)}.`, ids });
      } else setToast(null);
    });
  };
  const counts = useMemo(() => {
    const c = { qualified: 0, maybe: 0, not: 0, unscored: 0 };
    for (const r of rows) c[verdictOf(r) ?? "unscored"]++;
    return c;
  }, [rows]);
  // Multi-select: show anyone whose verdict is ticked. Defaults to Qualified + Maybe when anything is scored.
  const defaultShown = useMemo(
    () => (!removedView && counts.qualified + counts.maybe > 0 ? ["qualified", "maybe"] : ["qualified", "maybe", "not", "unscored"]),
    [removedView, counts.qualified, counts.maybe],
  );
  const [shown, setShown] = useState<Set<string>>(() => new Set(defaultShown));
  const [confirmNot, setConfirmNot] = useState(false);
  const clearNotRef = useRef<HTMLButtonElement>(null);
  const toggle = (k: string) => {
    hold();
    setShown((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };
  const [q, setQ] = useState(initialQuery ?? "");
  const [filters, setFiltersRaw] = useState<LeadFilterState>({ ...NO_FILTERS, ...initialFilters });
  // Keep the list at least as tall as it was before a filter change, so a shorter result
  // doesn't shrink the page under the cursor and make the browser jump the scroll position.
  const listRef = useRef<HTMLUListElement>(null);
  const [minH, setMinH] = useState(0);
  const hold = () => {
    const el = listRef.current;
    if (!el) return;
    // Only as tall as needed to keep the current viewport filled; no long blank card below.
    const needed = window.scrollY + window.innerHeight - (el.getBoundingClientRect().top + window.scrollY);
    setMinH(Math.max(0, Math.min(el.offsetHeight, needed)));
  };
  const setFilters: typeof setFiltersRaw = (v) => {
    hold();
    setFiltersRaw(v);
  };
  const [sort, setSort] = useState<SortKey>(initialSort);
  // null = everyone; otherwise only people found in that window.
  const [freshMode, setFreshModeRaw] = useState<FreshMode | null>(null);
  const setFreshMode = (m: FreshMode | null) => {
    hold();
    setFreshModeRaw(m);
  };
  const cutoff = fresh && freshMode ? freshCutoff(freshMode, fresh) : null;
  // "New" badges on cards always mean "since your last check".
  const badgeCutoff = fresh?.since ?? null;
  const [marking, startMarking] = useTransition();
  const markSeen = () => startMarking(async () => void (await markLeadsSeenAction(fresh?.now)));
  const chooseSort = (k: SortKey) => setSort(k);
  // Anything narrowing the list beyond the default view: shows "Clear all" in the toolbar.
  const shownIsDefault = shown.size === defaultShown.length && defaultShown.every((k) => shown.has(k));
  const narrowed = !shownIsDefault || Boolean(q) || activeFilterCount(filters) > 0 || Boolean(freshMode);
  const clearAll = () => {
    hold();
    setShown(new Set(defaultShown));
    setQ("");
    setFiltersRaw(NO_FILTERS);
    setFreshModeRaw(null);
  };
  const hasEnrichment = useMemo(() => rows.some((r) => r.enrichment), [rows]);
  // The lead shown in the quick-view panel on the right, if any.
  const [openId, setOpenId] = useState<string | null>(null);

  // Come back to the same spot: opening a person and pressing Back restores the ticked verdicts,
  // filters, search, sort and the lead you were on (kept per page for this browser tab).
  const memKey = `leads:${usePathname()}`;
  const ui = useRef({ shown, q, filters, sort, openId, freshMode });
  useEffect(() => {
    ui.current = { shown, q, filters, sort, openId, freshMode };
  });
  const last = useRef<string | null>(null);
  const restored = useRef(false);
  // withSpot: also record where the lead you're opening sits on screen (only on a click, never on
  // scroll, so the router's scroll reset on navigation can't overwrite it).
  const remember = useCallback(
    (withSpot = false) => {
      if (!restored.current) return;
      const { shown, q, filters, sort, openId, freshMode } = ui.current;
      try {
        const prev = JSON.parse(sessionStorage.getItem(memKey) ?? "{}");
        const el = last.current ? document.getElementById(`lead-${last.current}`) : null;
        const spot = withSpot ? { y: window.scrollY, last: last.current, top: el?.getBoundingClientRect().top } : { y: prev.y, last: prev.last, top: prev.top };
        sessionStorage.setItem(memKey, JSON.stringify({ shown: [...shown], q, filters, sort, open: openId, freshMode, ...spot }));
      } catch {}
    },
    [memKey],
  );
  useEffect(() => {
    let saved: { shown: string[]; q: string; filters: LeadFilterState; sort: SortKey; open?: string | null; freshMode?: FreshMode | null; y?: number; last?: string | null; top?: number } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(memKey) ?? "null");
    } catch {}
    const timers: ReturnType<typeof setTimeout>[] = [];
    let cancelled = false;
    const stop = () => (cancelled = true);
    if (saved?.shown) {
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from sessionStorage after hydration */
      setShown(new Set(saved.shown));
      if (initialQuery === undefined) setQ(saved.q ?? "");
      setFiltersRaw({ ...NO_FILTERS, ...saved.filters });
      if (saved.sort in SORTS) setSort(saved.sort);
      if (saved.freshMode && saved.freshMode in FRESH_LABEL) setFreshModeRaw(saved.freshMode);
      if (saved.open) setOpenId(saved.open);
      /* eslint-enable react-hooks/set-state-in-effect */
      const { y = 0, last: id = null, top = 120 } = saved;
      last.current = id;
      // Wait for the restored list to render (and for the router's own scroll reset), then put the
      // last-opened lead back where it was on screen. Stops as soon as you scroll yourself.
      window.addEventListener("wheel", stop, { once: true, passive: true });
      window.addEventListener("touchmove", stop, { once: true, passive: true });
      const place = () => {
        if (cancelled) return;
        const el = id ? document.getElementById(`lead-${id}`) : null;
        const target = el ? Math.max(0, el.getBoundingClientRect().top + window.scrollY - top) : y;
        if (Math.abs(window.scrollY - target) > 40) window.scrollTo(0, target);
      };
      for (const ms of [0, 80, 250, 500, 900]) timers.push(setTimeout(place, ms));
    }
    restored.current = true;
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchmove", stop);
    };
  }, [memKey, initialQuery]);
  useEffect(() => remember(), [shown, q, filters, sort, openId, freshMode, remember]);

  // How many people (in the ticked verdicts) gave each signal, for the quick chips.
  const signalCounts = useMemo(() => {
    const c: Record<string, number> = { follow: 0, reply: 0, quote: 0, repost: 0, like: 0 };
    for (const r of rows) {
      if (!shown.has(verdictOf(r) ?? "unscored")) continue;
      if (cutoff && !isFresh(r, cutoff)) continue;
      for (const t of r.types ? r.types.split(",") : []) if (t in c) c[t]++;
    }
    return c;
  }, [rows, shown, cutoff]);
  // New people in the ticked verdicts, per window (the chip shows the selected window, or "since last check").
  const freshCounts = useMemo(() => {
    const c: Record<FreshMode, number> = { seen: 0, "24h": 0, "7d": 0 };
    if (!fresh) return c;
    const cuts = (Object.keys(c) as FreshMode[]).map((m) => [m, freshCutoff(m, fresh)] as const);
    for (const r of rows) {
      if (!shown.has(verdictOf(r) ?? "unscored")) continue;
      for (const [m, cut] of cuts) if (isFresh(r, cut)) c[m]++;
    }
    return c;
  }, [rows, shown, fresh]);
  const toggleSignal = (t: string) =>
    setFilters((f) => ({ ...f, signals: f.signals.includes(t) ? f.signals.filter((x) => x !== t) : [...f.signals, t] }));

  const visible = useMemo(() => {
    const needle = q.toLowerCase();
    const cmp = SORTS[sort].cmp;
    return rows
      .filter((r) => {
        if (!shown.has(verdictOf(r) ?? "unscored")) return false;
        if (cutoff && !isFresh(r, cutoff)) return false;
        if (!passes(r, filters)) return false;
        if (!needle) return true;
        return `${r.username} ${r.name ?? ""} ${r.bio ?? ""} ${r.ai_role ?? ""} ${r.ai_company ?? ""}`.toLowerCase().includes(needle);
      })
      .sort(
        (a, b) =>
          // In Removed, people who engaged again come first.
          (removedView ? (b.reengaged ?? 0) - (a.reengaged ?? 0) : 0) || cmp(a, b) || byNum(fitKey, -1)(a, b) || byNum((r) => r.followers, -1)(a, b),
      );
  }, [rows, shown, q, sort, filters, removedView, cutoff]);

  const correct = (r: AudienceItem, value: Verdict) =>
    start(async () => {
      const v = value === r.ai_verdict ? null : value;
      apply({ id: r.account_id, verdict: v });
      await userVerdictAction(r.account_id, v);
    });
  const correctRef = useRef(correct);
  useEffect(() => {
    correctRef.current = correct;
  });

  // ---- quick view ----
  const openRow = openId ? rows.find((r) => r.account_id === openId) : undefined;
  const openIdx = openId ? visible.findIndex((r) => r.account_id === openId) : -1;
  // Where the open lead last sat in the list, so J/K still work after a correction filters it out.
  const lastIdx = useRef(0);
  useEffect(() => {
    if (openIdx >= 0) lastIdx.current = openIdx;
  }, [openIdx]);
  const show = useCallback((id: string | null, reveal = false) => {
    setOpenId(id);
    if (!id) return;
    last.current = id;
    if (!reveal) return;
    // Stepping with the keyboard: bring the lead into view (centred) only if it isn't already fully visible.
    const el = document.getElementById(`lead-${id}`);
    const box = el?.getBoundingClientRect();
    if (el && box && (box.top < 0 || box.bottom > window.innerHeight)) el.scrollIntoView({ block: box.height > window.innerHeight ? "start" : "center" });
  }, []);
  const step = useCallback(
    (dir: 1 | -1) => {
      if (!visible.length) return;
      let i: number;
      if (openIdx >= 0) i = openIdx + dir;
      // The open lead dropped out of the list: the next one now sits at its old index.
      else if (openId) i = dir === 1 ? lastIdx.current : lastIdx.current - 1;
      else i = 0;
      i = Math.max(0, Math.min(visible.length - 1, i));
      show(visible[i].account_id, true);
    },
    [visible, openIdx, openId, show],
  );
  // Load the neighbours' trails in the background so J/K feels instant.
  useEffect(() => {
    if (openIdx < 0) return;
    for (const n of [visible[openIdx + 1], visible[openIdx - 1]]) if (n) loadTrail(n.account_id);
  }, [openIdx, visible]);
  // J/K or arrows to move, Esc to close. Ignored while typing or with a modifier held.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (e.key === "Escape" && openId) {
        e.preventDefault();
        setOpenId(null);
      } else if (e.key === "j" || (openId && e.key === "ArrowDown")) {
        e.preventDefault();
        step(1);
      } else if (e.key === "k" || (openId && e.key === "ArrowUp")) {
        e.preventDefault();
        step(-1);
      } else if (openId && verdictForKey(e.key)) {
        // 1 / 2 / 3: Qualified / Maybe / Not a fit for the lead in the quick view.
        const row = rows.find((r) => r.account_id === openId);
        if (row?.ai_verdict) {
          e.preventDefault();
          correctRef.current(row, verdictForKey(e.key)!);
        }
      } else if (openId && e.key === "e") {
        const t = document.querySelector<HTMLButtonElement>("[data-lead-drawer] [data-enrich-trigger]");
        if (t && !t.disabled) {
          e.preventDefault();
          t.click();
        }
      } else if (openId && e.key === "o") {
        const row = rows.find((r) => r.account_id === openId);
        if (row) {
          e.preventDefault();
          window.open(`https://x.com/${row.username}`, "_blank", "noopener,noreferrer");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, step, rows]);
  // Clicking anywhere that isn't the panel or a lead card closes it.
  useEffect(() => {
    if (!openId) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t?.isConnected || t.closest("[data-lead-drawer],[data-lead-card]")) return;
      setOpenId(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [openId]);
  /** Avatar and name open the quick view; Cmd/Ctrl/middle-click still opens the full page in a new tab. */
  const quick = (id: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    show(id);
  };

  return (
    <div>
      {/* Toolbar, two rows: what you're looking at (New, verdicts, how they engaged, Clear all), then search, filters, sort and enrich. */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5 [&>*]:shrink-0 [&_button]:outline-none [&_button]:focus-visible:ring-2 [&_button]:focus-visible:ring-ring/40">
        {fresh && (
          <button
            type="button"
            onClick={() => setFreshMode(freshMode ? null : "seen")}
            aria-pressed={Boolean(freshMode)}
            title="People found since you last marked your leads as seen (new scans, rescans, auto-monitor runs and new followers)"
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-sm select-none transition-colors",
              freshMode ? "border-sky-600 bg-sky-600 text-white" : "border-sky-200 bg-sky-50 text-sky-800 hover:border-sky-300",
            )}
          >
            <span className={cn("size-2 rounded-full", freshMode ? "bg-white" : "bg-sky-500")} />
            New
            <span className={cn("tabular-nums", freshMode ? "text-white/80" : "text-sky-700/70")}>{freshCounts[freshMode ?? "seen"]}</span>
            {freshMode && <X className="-mr-0.5 size-3.5 text-white/80" aria-hidden />}
          </button>
        )}
        <div className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Show verdicts">
          {FILTERS.filter((f) => f.value !== "unscored" || counts.unscored > 0).map((f) => {
            const on = shown.has(f.value);
            // Verdicts outside the default view (Not a fit, Not scored) get an × while on, so it's obvious how to drop them.
            const extra = on && !defaultShown.includes(f.value);
            return (
              <button
                key={f.value}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(f.value)}
                title={on ? `Hide ${f.label}` : `Show ${f.label}`}
                className={cn(
                  "inline-flex h-full items-center gap-1.5 rounded-md px-2.5 text-[13px] whitespace-nowrap transition-colors",
                  on ? "bg-muted font-medium text-foreground" : "text-muted-foreground/70 hover:text-foreground",
                )}
              >
                <span className={cn("size-2 rounded-full", f.dot, !on && "opacity-40")} />
                {f.label}
                <span className="tabular-nums text-muted-foreground">{counts[f.value]}</span>
                {extra && <X className="-mr-1 size-3.5 text-muted-foreground" aria-hidden />}
              </button>
            );
          })}
        </div>
        {!removedView && counts.not > 0 && (
          <div className="relative">
            <button
              ref={clearNotRef}
              type="button"
              onClick={() => setConfirmNot((o) => !o)}
              className={cn(control, "px-2")}
              title={`Clear out Not a fit: remove ${people(counts.not)} from your leads`}
              aria-label="Clear out Not a fit"
            >
              <EyeOff />
            </button>
            <Popover anchor={clearNotRef} open={confirmNot} onClose={() => setConfirmNot(false)} align="start" className="w-80 rounded-xl border border-border bg-card p-4 shadow-lg">
                  <div className="text-sm font-medium">Remove {people(counts.not)} marked Not a fit?</div>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    They leave {postLabels ? "All leads and every post" : "this post and All leads"}, stay gone on rescans, and won&apos;t be scored by AI
                    again. You can restore them any time from Removed.
                  </p>
                  <div className="mt-3 flex justify-end gap-2">
                    <button type="button" onClick={() => setConfirmNot(false)} className="h-8 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground">
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmNot(false);
                        act(rows.filter((r) => verdictOf(r) === "not").map((r) => r.account_id));
                      }}
                      className="h-8 rounded-md bg-foreground px-3 text-sm font-medium text-background hover:bg-foreground/90"
                    >
                      Remove {counts.not}
                    </button>
                  </div>
            </Popover>
          </div>
        )}
        <div className="inline-flex h-8 shrink-0 items-center rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Filter by how they engaged">
          {ENGAGEMENT_ORDER.filter((t) => t !== "follow" || (signalCounts.follow > 0 && rows.some((r) => !r.followed_at))).map((t) => {
            const e = ENGAGEMENT[t];
            const Icon = e.icon;
            const on = filters.signals.includes(t);
            return (
              <button
                key={t}
                type="button"
                onClick={() => toggleSignal(t)}
                aria-pressed={on}
                title={on ? `Stop filtering to people who ${e.label.toLowerCase()}` : `Only people who ${e.label.toLowerCase()}`}
                className={cn(
                  "inline-flex h-full items-center gap-1 rounded-md px-2 text-[13px] transition-colors",
                  on ? e.pill + " font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-3.5" />
                <span className="tabular-nums">{signalCounts[t]}</span>
                {on && <X className="-mr-0.5 size-3 opacity-70" aria-hidden />}
              </button>
            );
          })}
        </div>
        {narrowed && (
          <button type="button" onClick={clearAll} className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg px-2 text-[13px] font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground" title="Back to the default view: Qualified and Maybe, no filters or search">
            <X className="size-3.5" />
            Clear all
          </button>
        )}
      </div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5 [&>*]:shrink-0">
        <label className="relative min-w-48 flex-1 shrink!">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => {
              hold();
              setQ(e.target.value);
            }}
            placeholder="Search name, role, company, bio"
            className="h-8 w-full rounded-lg border border-border bg-card pr-8 pl-8 text-[13px] outline-none focus:ring-2 focus:ring-ring/40"
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                hold();
                setQ("");
              }}
              aria-label="Clear search"
              className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </label>
        <LeadFilters
          value={filters}
          onChange={setFilters}
          posts={postLabels ? Object.entries(postLabels).map(([id, label]) => ({ id, label })) : undefined}
          showEnrichment={Boolean(enrich) || hasEnrichment}
        />
        <SortMenu value={sort} onChange={chooseSort} hasEnrichment={hasEnrichment} />
        <CsvButton rows={visible} parse={enrichmentOf} />
        {enrich && !removedView && (
          <EnrichButton
            ids={visible.filter((r) => r.source === "live" && !r.protected && !r.enrichment).map((r) => r.account_id)}
            config={enrich}
            label="Enrich"
          />
        )}
        {!removedView && removedCount > 0 && (
          <Link href="/audience/removed" className={cn(control, "text-muted-foreground")} title="People you removed. Restore them any time.">
            <EyeOff />
            <span className="tabular-nums">{removedCount}</span>
          </Link>
        )}
      </div>

      {fresh && freshMode && (
        <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-sky-200 bg-sky-50/60 px-3 py-1.5 text-sm text-sky-950/80">
          <span>
            <span className="font-medium tabular-nums">{visible.length}</span> new {visible.length === 1 ? "lead" : "leads"}{" "}
            {freshMode === "seen" ? <>since your last check, {fmtWhen(fresh.since)}</> : <>in the {FRESH_LABEL[freshMode].toLowerCase()}</>}
          </span>
          <div className="inline-flex overflow-hidden rounded-md border border-sky-200 bg-card text-xs" role="group" aria-label="New since">
            {(Object.keys(FRESH_LABEL) as FreshMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setFreshMode(m)}
                aria-pressed={freshMode === m}
                className={cn(
                  "border-l border-sky-200 px-2 py-1 first:border-l-0",
                  freshMode === m ? "bg-sky-600 text-white" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {FRESH_LABEL[m]}
                <span className="ml-1 tabular-nums opacity-70">{freshCounts[m]}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={markSeen}
            disabled={marking || freshCounts.seen === 0}
            title="Clear the New badges. Anything found after this page loaded stays new."
            className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50 disabled:hover:bg-transparent"
          >
            <CheckCheck className="size-3.5" />
            {marking ? "Marking…" : "Mark all seen"}
          </button>
        </div>
      )}
      {selected.size > 0 && (
        <div className="sticky top-2 z-10 mb-2 flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-2 text-sm shadow-md">
          <span className="font-medium tabular-nums">{selected.size} selected</span>
          {visible.length > selected.size && (
            <button type="button" onClick={() => setSelected(new Set(visible.map((r) => r.account_id)))} className="text-muted-foreground hover:text-foreground hover:underline">
              Select all {visible.length} shown
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={() => setSelected(new Set())} className="h-8 rounded-md px-3 text-muted-foreground hover:text-foreground">
              Clear
            </button>
            <CsvButton rows={visible.filter((r) => selected.has(r.account_id))} parse={enrichmentOf} label={`Download ${selected.size}`} />
            {enrich && !removedView && (() => {
              const live = visible.filter((r) => selected.has(r.account_id) && r.source === "live" && !r.protected);
              const noEmail = live.filter((r) => !enrichmentOf(r)?.email).map((r) => r.account_id);
              const noLinkedIn = live.filter((r) => { const e = enrichmentOf(r); return !e?.linkedin_url && e?.linkedin_outcome !== "not_found"; }).map((r) => r.account_id);
              const notEnriched = live.filter((r) => !r.enrichment).map((r) => r.account_id);
              return (
                <>
                  {notEnriched.length > 0 && <EnrichButton ids={notEnriched} config={enrich} label={`Enrich ${notEnriched.length}`} />}
                  {noEmail.length > 0 && <EnrichButton ids={noEmail} config={enrich} fields={["email"]} label={`Find ${noEmail.length === 1 ? "email" : `${noEmail.length} emails`}`} />}
                  {noLinkedIn.length > 0 && <EnrichButton ids={noLinkedIn} config={enrich} fields={["linkedin"]} label={`Find LinkedIn${noLinkedIn.length > 1 ? ` (${noLinkedIn.length})` : ""}`} />}
                </>
              );
            })()}
            <button
              type="button"
              onClick={() => act([...selected])}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-foreground px-3 font-medium text-background hover:bg-foreground/90"
            >
              {removedView ? <RotateCcw className="size-3.5" /> : <EyeOff className="size-3.5" />}
              {removedView ? "Restore" : "Remove"} {selected.size}
            </button>
          </div>
        </div>
      )}

      <ul ref={listRef} style={minH && visible.length ? { minHeight: minH } : undefined} className="divide-y divide-border self-start rounded-xl border border-border bg-card [&>li:first-child]:rounded-t-xl [&>li:last-child]:rounded-b-xl">
        {visible.map((r) => {
          const v = verdictOf(r);
          const types = ENGAGEMENT_ORDER.filter((t) => r.types.split(",").includes(t));
          const writes = r.writes?.length
            ? r.writes
            : (r.wrote?.split("\n---\n").map((text) => ({ type: "reply", text, id: null, post: "" })) ?? []);
          return (
            <li
              key={r.account_id}
              id={`lead-${r.account_id}`}
              data-lead-card
              onClickCapture={() => {
                last.current = r.account_id;
                remember(true);
              }}
              onClick={(e) => {
                // The card body opens the quick view; links, buttons and text selection keep their own behaviour.
                if ((e.target as Element).closest("a,button,input,label,select,textarea,details,[role=menu]")) return;
                if (window.getSelection()?.toString()) return;
                show(openId === r.account_id ? null : r.account_id);
              }}
              aria-current={openId === r.account_id || undefined}
              className={cn(
                "group/lead group relative grid cursor-pointer grid-cols-1 gap-x-4 py-4 pr-4 pl-9 sm:grid-cols-[1fr_auto] sm:pr-5 transition-colors",
                openId === r.account_id
                  ? "bg-sky-50/70 shadow-[inset_3px_0_0_var(--color-sky-500)]"
                  : selected.has(r.account_id)
                    ? "bg-sky-50/40 hover:bg-sky-50/60"
                    : "hover:bg-muted/30",
              )}>
              <input
                type="checkbox"
                aria-label={`Select @${r.username}`}
                checked={selected.has(r.account_id)}
                onChange={() =>
                  setSelected((s) => {
                    const next = new Set(s);
                    if (next.has(r.account_id)) next.delete(r.account_id);
                    else next.add(r.account_id);
                    return next;
                  })
                }
                className={cn(
                  // 16px box centered on the 40px avatar (16px row padding + 20px - 8px), 8px clear of it.
                  "absolute top-[28px] left-3 size-4 cursor-pointer rounded accent-foreground transition-opacity",
                  selected.size ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus:opacity-100",
                )}
              />
              <div className="flex min-w-0 gap-3">
                <Link href={`/people/${encodeURIComponent(r.account_id)}`} onClick={quick(r.account_id)} className="shrink-0 self-start rounded-full hover:opacity-90" title="Quick view (Cmd-click for full profile)">
                  <Avatar src={r.avatar_url} name={r.username} size={40} />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2 leading-6">
                    <Link href={`/people/${encodeURIComponent(r.account_id)}`} onClick={quick(r.account_id)} className="text-[15px] font-semibold hover:underline" title="Quick view (Cmd-click for full profile)">
                      {r.name ?? `@${r.username}`}
                    </Link>
                    <a href={`https://x.com/${r.username}`} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground hover:text-sky-600 hover:underline" title="Open their X profile">
                      @{r.username}
                    </a>
                    {badgeCutoff && isFresh(r, badgeCutoff) && <NewBadge r={r} cutoff={badgeCutoff} />}
                    {r.followers != null && <span className="text-xs text-muted-foreground">· {compact(r.followers)} followers</span>}
                    {(() => {
                      const site = websiteFor(r);
                      const host = site && domainOf(site);
                      return host ? (
                        <a
                          href={site}
                          target="_blank"
                          rel="noreferrer nofollow"
                          className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline"
                          title={site}
                        >
                          · {host} <ExternalLink className="size-3" />
                        </a>
                      ) : null;
                    })()}
                  </div>
                  {/* Their own X profile, word for word: links and @mentions clickable. */}
                  <p className="mt-1 max-w-2xl text-[13.5px] leading-relaxed break-words whitespace-pre-line text-foreground/75">
                    {r.bio ? <RichText text={decodeEntities(r.bio)} /> : <span className="text-muted-foreground">{r.protected ? "Protected account." : "No bio."}</span>}
                  </p>
                  {r.ai_reason && (
                    <p className="mt-3 flex max-w-2xl items-start gap-1.5 rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-violet-950/75" title="Why the AI scored them this way">
                      <Sparkles className="mt-0.5 size-3 shrink-0 text-violet-500" />
                      <span>{r.ai_reason}</span>
                    </p>
                  )}
                  {writes.slice(0, 2).map((w, i) =>
                    r.source === "live" && w.post ? (
                      <a
                        key={i}
                        href={writeHref(r.username, w)}
                        target="_blank"
                        rel="noreferrer"
                        title={`Open this ${w.type} on X`}
                        className="group mt-3 block max-w-2xl rounded-xl border border-border px-3 py-2 text-sm text-foreground/85 hover:bg-muted/40"
                      >
                        <span className="line-clamp-3">{tweetText(w.text)}</span>
                        <span className="mt-0.5 inline-flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
                          View {w.type} on X <ExternalLink className="size-3" />
                        </span>
                      </a>
                    ) : (
                      <blockquote key={i} className="mt-3 max-w-2xl rounded-xl border border-border px-3 py-2 text-sm text-foreground/85 line-clamp-3">
                        {tweetText(w.text)}
                      </blockquote>
                    ),
                  )}
                  {writes.length > 2 && <div className="mt-1 text-xs text-muted-foreground">+{writes.length - 2} more</div>}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {types.map((t) => {
                      const E = ENGAGEMENT[t];
                      const at = t === "follow" ? newFollowAt(r) : null;
                      return (
                        <span
                          key={t}
                          className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium ring-1 ring-inset", E.pill)}
                          title={
                            t === "follow"
                              ? at
                                ? `First seen following you on ${shortDate(at)}. X doesn’t give the exact follow date.`
                                : "Already followed you when tracking started. X doesn’t say when they followed."
                              : undefined
                          }
                        >
                          <E.icon className="size-3.5" />
                          {t === "follow"
                            ? at
                              ? `Followed you · ${shortDate(at)}`
                              : r.followed_at
                                ? `Follows you · since before ${shortDate(new Date(r.followed_at).getTime())}`
                                : "Follows you"
                            : E.label}
                        </span>
                      );
                    })}
                    {postLabels && r.post_ids && (
                      <span className="ml-1 truncate" title={r.post_ids.split(",").map((p) => postLabels[p] ?? p).join("\n")}>
                        on {r.post_ids.split(",").length === 1 ? (postLabels[r.post_ids] ?? "1 post") : `${r.post_ids.split(",").length} posts`}
                      </span>
                    )}
                    {r.via && !(postLabels && r.post_ids && !r.post_ids.includes(",")) && <ViaBadge via={r.via} />}
                    {removedView && r.reengaged ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800" title="They replied or quoted one of your posts after you removed them">
                        Engaged again
                      </span>
                    ) : null}
                    {removedView && r.removed_at && <span>Removed {fmtShort(r.removed_at)}</span>}
                    <TrailBadge r={r} showCount={!postLabels} />
                  </div>
                  <EnrichProgress id={r.account_id} />
                  {enrichmentOf(r) && <EnrichmentResult id={r.account_id} e={enrichmentOf(r)!} config={enrich} />}
                </div>
              </div>

              {/* One quiet row: icon actions that surface on hover (always on the open lead), then the verdict pill. */}
              <div className="mt-2 flex items-center gap-0.5 self-start sm:mt-0">
                <div
                  className={cn(
                    "flex items-center gap-0.5 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/lead:opacity-100 [@media(hover:hover)]:focus-within:opacity-100 [@media(hover:hover)]:has-[[aria-expanded=true]]:opacity-100",
                    openId === r.account_id && "[@media(hover:hover)]:opacity-100",
                  )}
                >
                  {enrich && !removedView && r.source === "live" && !r.protected && (
                    <EnrichButton ids={[r.account_id]} config={enrich} label={enrichmentOf(r)?.status === "error" ? "Retry enrich" : r.enrichment ? "Re-enrich" : "Enrich"} size="icon" />
                  )}
                  {r.source === "live" && <OpenOnX username={r.username} />}
                  {!removedView && (
                    <Tip label="Remove from leads">
                      <button type="button" onClick={() => act([r.account_id])} aria-label="Remove from leads" className={ICON_BUTTON}>
                        <EyeOff className="size-3.5" />
                      </button>
                    </Tip>
                  )}
                </div>
                {removedView ? (
                  <button
                    type="button"
                    onClick={() => act([r.account_id])}
                    className="ml-1 inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-foreground ring-1 ring-border ring-inset hover:bg-muted"
                    title="Put them back in your leads"
                  >
                    <RotateCcw className="size-3" />
                    Restore
                  </button>
                ) : (
                  r.ai_verdict && (
                    <VerdictMenu value={v} ai={r.ai_verdict as Verdict} score={r.ai_score} corrected={Boolean(r.user_verdict)} onChange={(k) => correct(r, k)} className="ml-1" />
                  )
                )}
              </div>
            </li>
          );
        })}
        {visible.length === 0 && (
          <li className="px-5 py-12 text-center text-sm text-muted-foreground">
            {removedView && !rows.length
              ? "You haven't removed anyone."
              : shown.size === 0
              ? "Tick a verdict above to see people."
              : freshMode && !q && activeFilterCount(filters) === 0
                ? freshMode === "seen"
                  ? "You're all caught up. New people show up here after a scan or an auto-monitor run."
                  : `Nobody new in the ${FRESH_LABEL[freshMode].toLowerCase()}.`
                : "Nobody matches."}
            {narrowed && !(removedView && !rows.length) && (
              <button type="button" onClick={clearAll} className="ml-1.5 font-medium text-foreground hover:underline">
                Clear all
              </button>
            )}
          </li>
        )}
      </ul>

      {toast && (
        <div role="status" className="fixed bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-zinc-900 px-4 py-2.5 text-sm text-white shadow-lg">
          <span>{toast.text}</span>
          {toast.ids.length > 0 && (
            <button type="button" onClick={() => act(toast.ids, true)} className="font-medium text-sky-300 hover:text-sky-200">
              Undo
            </button>
          )}
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="text-white/60 hover:text-white">
            <X className="size-3.5" />
          </button>
        </div>
      )}
      {openRow && (
        <LeadDrawer
          r={openRow}
          verdict={verdictOf(openRow)}
          position={openIdx}
          total={visible.length}
          enrich={enrich}
          enrichment={enrichmentOf(openRow)}
          onCorrect={(k) => correct(openRow, k)}
          onStep={step}
          onClose={() => setOpenId(null)}
          onOpenFull={() => remember(true)}
        />
      )}
    </div>
  );
}

const fmtShort = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** "via @eightsleep": the lead came from scanning a competitor's post. */
function ViaBadge({ via }: { via: string }) {
  const hs = via.split(",");
  return (
    <span
      className="inline-flex items-center rounded-full bg-violet-500/10 px-2 py-0.5 font-medium text-violet-700"
      title={`Engaged with ${hs.map((h) => `@${h}`).join(", ")}'s post${hs.length > 1 ? "s" : ""} (competitor)`}
    >
      via {hs.length > 2 ? `@${hs[0]} +${hs.length - 1}` : hs.map((h) => `@${h}`).join(", ")}
    </span>
  );
}

/** "Engaged with 4 of your posts since Mar 2": shown only for people who keep coming back. */
function TrailBadge({ r, showCount }: { r: AudienceItem; showCount: boolean }) {
  if (!r.trail_posts || r.trail_posts < 2) return null;
  const since = r.first_seen ? new Date(r.first_seen).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  const wrote = (r.trail_replies ?? 0) + (r.trail_quotes ?? 0);
  return (
    <Link
      href={`/people/${encodeURIComponent(r.account_id)}`}
      className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2 py-0.5 font-medium text-sky-700 hover:bg-sky-500/20"
      title={`${r.trail_posts} of your posts${wrote ? `, ${wrote} repl${wrote === 1 ? "y or quote" : "ies or quotes"}` : ""}. Open their engagement trail.`}
    >
      Repeat{showCount && ` · ${r.trail_posts} posts`}{since && ` since ${since}`}
    </Link>
  );
}

/** "New" for someone found since your last check; "New activity" for someone you'd already seen who engaged again. */
function NewBadge({ r, cutoff }: { r: AudienceItem; cutoff: string }) {
  const first = (r.found_at ?? "") > cutoff;
  return (
    <span
      suppressHydrationWarning
      className="self-center rounded-full bg-sky-600 px-1.5 py-px text-[11px] leading-4 font-medium text-white"
      title={first ? `First found ${fmtWhen(r.found_at!)}` : `Engaged again; found ${fmtWhen(r.last_found_at!)}`}
    >
      {first ? "New" : "New activity"}
    </span>
  );
}

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

const SORT_GROUPS: { label: string; keys: SortKey[] }[] = [
  { label: "Fit", keys: ["fit", "enrichment"] },
  { label: "Followers", keys: ["followers", "followers_asc"] },
  { label: "Engagement", keys: ["signals", "wrote", "followed"] },
  { label: "Other", keys: ["newest", "name"] },
];
const SORT_HINT: Partial<Record<SortKey, string>> = {
  fit: "Your corrections first, then the AI score",
  signals: "Most signals across your posts",
  wrote: "Replies and quotes before likes and reposts",
  newest: "Most recently found by a scan",
  followed: "Most recent follows first",
};

/** Sort picker in the same popover style as Filters. */
function SortMenu({ value, onChange, hasEnrichment }: { value: SortKey; onChange: (k: SortKey) => void; hasEnrichment: boolean }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <div className="relative">
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={control}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <ArrowDownUp className="size-4 text-muted-foreground" />
        {SORTS[value].label}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} role="menu" className="w-64 rounded-xl border border-border bg-card p-1.5 shadow-lg">
            {SORT_GROUPS.map((g) => {
              const keys = g.keys.filter((k) => k !== "enrichment" || hasEnrichment);
              if (!keys.length) return null;
              return (
                <div key={g.label} className="py-1 first:pt-0 last:pb-0">
                  <div className="px-2.5 pt-1 pb-0.5 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{g.label}</div>
                  {keys.map((k) => (
                    <button
                      key={k}
                      role="menuitemradio"
                      aria-checked={value === k}
                      onClick={() => {
                        onChange(k);
                        setOpen(false);
                      }}
                      className={cn(
                        "flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted",
                        value === k && "bg-muted font-medium",
                      )}
                    >
                      <Check className={cn("mt-0.5 size-3.5 shrink-0", value === k ? "opacity-100" : "opacity-0")} />
                      <span>
                        {SORTS[k].label}
                        {SORT_HINT[k] && <span className="block text-xs font-normal text-muted-foreground">{SORT_HINT[k]}</span>}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
      </Popover>
    </div>
  );
}
