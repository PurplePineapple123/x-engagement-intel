"use client";

import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { usePathname } from "next/navigation";
import { ArrowDownUp, BadgeCheck, Check, ChevronDown, SearchX, ExternalLink, Archive, Heart, MessageCircle, Quote, Repeat2, RotateCcw, Search, SlidersHorizontal, UserPlus, X } from "lucide-react";
import { Avatar } from "./avatar";
import { cn, compact } from "@/lib/utils";
import { control } from "@/components/ui/control";
import { Popover } from "@/components/ui/popover";
import { markLeadsSeenAction, removeLeadsAction, restoreLeadsAction, userVerdictAction } from "@/app/actions";
import type { AudienceItem } from "./audience-table";
import { OtherFitMarks } from "./other-fits";
import { decodeEntities, domainOf, tweetText, websiteFor } from "@/lib/web";
import { activeFilterCount, NO_FILTERS, type LeadFilterState } from "./lead-filters";
import { FRESH_LABEL, LeadPanel, type FreshMode } from "./lead-panel";
import { canFindEmail, canFindLinkedIn, EmailChip, emailButtonInbox, emailState, EnrichButton, EnrichProgress, FindFieldButton, noEmailText, type EnrichConfig, type EnrichmentView } from "./enrich";
import { LeadDrawer, loadTrail } from "./lead-drawer";
import { CsvButton, writeHref } from "./reach";
import { useRefreshOnEnrich } from "./enrich-runs";
import { SortHead } from "./ui/sort-head";
import { ICON_BUTTON, OpenOnX, Tip, VerdictMenu, verdictForKey, type Verdict } from "./verdict";


// Soft tinted pills so signals stand out without shouting; colours follow X's own (reply blue, repost green, like pink).
const ENGAGEMENT: Record<string, { icon: typeof Heart; label: string; pill: string }> = {
  follow: { icon: UserPlus, label: "Followed you", pill: "bg-amber-50 text-amber-800 ring-amber-200" },
  reply: { icon: MessageCircle, label: "Replied", pill: "bg-sky-50 text-sky-700 ring-sky-200" },
  quote: { icon: Quote, label: "Quoted", pill: "bg-violet-50 text-violet-700 ring-violet-200" },
  repost: { icon: Repeat2, label: "Reposted", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  like: { icon: Heart, label: "Liked", pill: "bg-rose-50 text-rose-700 ring-rose-200" },
};
const ENGAGEMENT_ORDER = ["follow", "reply", "quote", "repost", "like"];
/** Strongest signal first in the "What they did" icons: words beat a follow, a follow beats a tap. */
const SIGNAL_ORDER = ["reply", "quote", "follow", "repost", "like"];

const DAY = 86_400_000;
/** A follow counts as new when a check saw it appear (not one of the followers there when tracking began). */
const newFollowAt = (r: AudienceItem) => (r.followed_at && !r.follow_baseline ? new Date(r.followed_at).getTime() : null);
const shortDate = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

const verdictOf = (r: AudienceItem) => (r.user_verdict ?? r.ai_verdict) as Verdict | null;
/** The Fit bucket: a verdict, "private" for protected accounts X hides (nothing to score), or "unscored". */
const fitOf = (r: AudienceItem) => verdictOf(r) ?? (r.protected ? "private" : "unscored");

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

/** since: your last "Mark all seen"; now: when the page was rendered (server time, so counts match on hydration). */
export interface FreshConfig {
  since: string;
  now: string;
}
const freshCutoff = (mode: FreshMode, f: FreshConfig) =>
  mode === "seen" ? f.since : new Date(Date.parse(f.now) - (mode === "24h" ? 1 : 7) * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z");
/** First found after the cutoff: a person you'd never seen before. Known people who turn up again are "engaged again", not new. */
const isFresh = (r: AudienceItem, cutoff: string) => (r.last_found_at ?? "") > cutoff && (r.found_at ?? "") > cutoff;
/** How far back "Engaged again" looks. */
const AGAIN_DAYS = 7;
/**
 * Someone you already knew who engaged again within the window: a later post, or a reply after a like.
 * The hour of slack keeps one scan that found a like and a reply minutes apart from counting.
 */
const isAgain = (r: AudienceItem, cutoff: string) =>
  Boolean(r.found_at && r.last_found_at) && r.last_found_at! > cutoff && Date.parse(r.last_found_at!) - Date.parse(r.found_at!) > 3_600_000;
/** Opened since anything new turned up (quick view or person page): no longer New. */
const viewedSince = (r: AudienceItem, viewed?: Set<string>) =>
  Boolean(viewed?.has(r.account_id)) || (r.viewed_at != null && r.viewed_at >= (r.last_found_at ?? ""));
/** New since your last check and not opened since: the badge and the New count. */
const isNew = (r: AudienceItem, since: string, viewed?: Set<string>) => isFresh(r, since) && !viewedSince(r, viewed);

/** Clears New badges without holding up navigation (see /api/leads/seen). */
function postSeen(body: { id: string } | { at: string }) {
  const json = JSON.stringify(body);
  if (typeof navigator !== "undefined" && "sendBeacon" in navigator && navigator.sendBeacon("/api/leads/seen", new Blob([json], { type: "application/json" }))) return;
  void fetch("/api/leads/seen", { method: "POST", headers: { "content-type": "application/json" }, body: json, keepalive: true }).catch(() => {});
}

/** The extra filters from the Filters panel. */
function passes(r: AudienceItem, f: LeadFilterState) {
  if (f.minFollowers > 0 && (r.followers ?? 0) < f.minFollowers) return false;
  if (f.maxFollowers != null && (r.followers == null || r.followers > f.maxFollowers)) return false;
  if (f.minScore > 0 && (r.ai_score ?? -1) < f.minScore) return false;
  const types = r.types ? r.types.split(",") : [];
  if (f.signals.length && !f.signals.some((s) => types.includes(s))) return false;
  const posts = r.post_ids ? r.post_ids.split(",") : [];
  if (f.multiPost && posts.length < 2) return false;
  if (f.post && !f.post.split(",").some((id) => posts.includes(id))) return false;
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
  postMeta,
  enrich,
  initialSort = "fit",
  initialFilters,
  fresh,
  view = "active",
  removedCount = 0,
  initialQuery,
  heading,
  intro,
  views = true,
  clearNewOnLeave = false,
}: {
  items: AudienceItem[];
  postLabels?: Record<string, string>;
  /** Author, date and text for the Post filter's picker (keys match postLabels). */
  postMeta?: Record<string, { text: string; author: string; avatar: string | null; date: string; competitor: boolean }>;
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
  /** Title at the top of the filter panel (e.g. "Leads"). */
  heading?: string;
  /** Shown above the toolbar, e.g. a notice about removed people. */
  intro?: React.ReactNode;
  /** All / New / Removed at the top of the panel (off on Followers). */
  views?: boolean;
  /** Main Leads page: leaving it marks everything that was new on arrival as seen. */
  clearNewOnLeave?: boolean;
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
        showToast({ text: `${restoring ? "Restored" : "Archived"} ${people(ids.length)}.`, ids });
      } else setToast(null);
    });
  };
  const counts = useMemo(() => {
    const c = { qualified: 0, maybe: 0, not: 0, unscored: 0, private: 0 };
    for (const r of rows) c[fitOf(r)]++;
    return c;
  }, [rows]);
  // Multi-select: show anyone whose verdict is ticked. Defaults to Qualified + Maybe when anything is scored.
  const defaultShown = useMemo(
    () => (!removedView && counts.qualified + counts.maybe > 0 ? ["qualified", "maybe"] : ["qualified", "maybe", "not", "unscored", "private"]),
    [removedView, counts.qualified, counts.maybe],
  );
  // Untouched, the Fit filter follows the default, so it stays right when verdicts arrive (a scan, or switching business).
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const defaultSet = useMemo(() => new Set(defaultShown), [defaultShown]);
  const shown = picked ?? defaultSet;
  const setShown = (next: Set<string>) => setPicked(next.size === defaultShown.length && defaultShown.every((k) => next.has(k)) ? null : next);
  const toggle = (k: string) => {
    hold();
    setPicked((prev) => {
      const next = new Set(prev ?? defaultSet);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };
  const [q, setQ] = useState(initialQuery ?? "");
  const [filters, setFiltersRaw] = useState<LeadFilterState>({ ...NO_FILTERS, ...initialFilters });
  // Keep the list at least as tall as it was before a filter change, so a shorter result
  // doesn't shrink the page under the cursor and make the browser jump the scroll position.
  const listRef = useRef<HTMLDivElement>(null);
  const [minH, setMinH] = useState(0);
  const hold = () => {
    scrollCheck.current = true;
    const el = listRef.current;
    if (!el) return;
    // Scrolled down into the list: any filter, search, view or sort change starts the results from the top,
    // so a shorter list never reads as "no leads". (Back-navigation restore is separate and untouched.)
    if (el.getBoundingClientRect().top < 60) {
      window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - 120) });
      setMinH(0);
      return;
    }
    // Only as tall as needed to keep the current viewport filled; no long blank card below.
    const needed = window.scrollY + window.innerHeight - (el.getBoundingClientRect().top + window.scrollY);
    setMinH(Math.max(0, Math.min(el.offsetHeight, needed)));
  };
  // After a filter change the page keeps its height (hold), so a short result could sit above the
  // viewport and read as an empty table. When the last row is out of sight above, show the list's top.
  const scrollCheck = useRef(false);
  useLayoutEffect(() => {
    if (!scrollCheck.current) return;
    scrollCheck.current = false;
    const el = listRef.current;
    const last = el?.lastElementChild;
    if (!el || !last) return;
    if (last.getBoundingClientRect().bottom < 140) window.scrollTo({ top: Math.max(0, window.scrollY + el.getBoundingClientRect().top - 120) });
  });
  const setFilters: typeof setFiltersRaw = (v) => {
    hold();
    setFiltersRaw(v);
  };
  const [sort, setSort] = useState<SortKey>(initialSort);
  // A column header clicked twice flips its order.
  const [sortAsc, setSortAsc] = useState(false);
  // null = everyone; otherwise only people found in that window.
  const [freshMode, setFreshModeRaw] = useState<FreshMode | null>(null);
  const setFreshMode = (m: FreshMode | null) => {
    hold();
    setFreshModeRaw(m);
    if (m) setAgainRaw(false);
  };
  const cutoff = fresh && freshMode ? freshCutoff(freshMode, fresh) : null;
  // The Engaged again view: known people who came back in the last week. Exclusive with New.
  const [again, setAgainRaw] = useState(false);
  const setAgain = (on: boolean) => {
    hold();
    setAgainRaw(on);
    if (on) setFreshModeRaw(null);
  };
  const againCutoff = fresh ? new Date(Date.parse(fresh.now) - AGAIN_DAYS * 86_400_000).toISOString().replace(/\.\d+Z$/, "Z") : null;
  // "New" badges on cards always mean "since your last check".
  const badgeCutoff = fresh?.since ?? null;
  // Leads opened on this visit: their New badge goes at once (the server records it too).
  const [viewed, setViewed] = useState<Set<string>>(() => new Set());
  const markViewed = useCallback(
    (id: string) => {
      const r = items.find((x) => x.account_id === id);
      if (!r || !badgeCutoff || !isNew(r, badgeCutoff)) return;
      setViewed((v) => (v.has(id) ? v : new Set(v).add(id)));
      postSeen({ id });
    },
    [items, badgeCutoff],
  );
  // Leaving the Leads page (another page, or closing the tab) marks what was new when it loaded as seen.
  // Only after a real look: React's dev double-mount and a bounce-through don't count.
  const leaveAt = fresh?.now;
  useEffect(() => {
    if (!clearNewOnLeave || !leaveAt) return;
    const since = Date.now();
    let sent = false;
    const leave = () => {
      if (sent || Date.now() - since < 2500) return;
      sent = true;
      postSeen({ at: leaveAt });
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      leave();
    };
  }, [clearNewOnLeave, leaveAt]);
  const [marking, startMarking] = useTransition();
  const markSeen = () => startMarking(async () => void (await markLeadsSeenAction(fresh?.now)));
  const chooseSort = (k: SortKey) => {
    hold();
    setSort(k);
    setSortAsc(false);
  };
  const headerSort = (k: SortKey) => {
    if (k === sort) {
      hold();
      setSortAsc((a) => !a);
    } else chooseSort(k);
  };
  // Anything narrowing the list beyond the default view: shows "Clear all" in the toolbar.
  const shownIsDefault = shown.size === defaultShown.length && defaultShown.every((k) => shown.has(k));
  const narrowed = !shownIsDefault || Boolean(q) || activeFilterCount(filters) > 0 || Boolean(freshMode) || again;
  const clearAll = () => {
    hold();
    setShown(new Set(defaultShown));
    setQ("");
    setFiltersRaw(NO_FILTERS);
    setFreshModeRaw(null);
    setAgainRaw(false);
  };
  const hasEnrichment = useMemo(() => rows.some((r) => r.enrichment), [rows]);
  // The Post filter's choices, each with how many leads (and qualified) it brought.
  const pickerPosts = useMemo(() => {
    if (!postLabels) return undefined;
    const leads: Record<string, number> = {};
    const qualified: Record<string, number> = {};
    for (const r of rows)
      for (const id of r.post_ids ? r.post_ids.split(",") : []) {
        leads[id] = (leads[id] ?? 0) + 1;
        if (verdictOf(r) === "qualified") qualified[id] = (qualified[id] ?? 0) + 1;
      }
    return Object.entries(postLabels).map(([id, label]) => ({ id, label, ...postMeta?.[id], leads: leads[id] ?? 0, qualified: qualified[id] ?? 0 }));
  }, [postLabels, postMeta, rows]);
  // The lead shown in the quick-view panel on the right, if any.
  const [openId, setOpenId] = useState<string | null>(null);

  // Come back to the same spot: opening a person and pressing Back restores the ticked verdicts,
  // filters, search, sort and the lead you were on (kept per page for this browser tab).
  const listPath = usePathname();
  const memKey = `leads:${listPath}`;
  const ui = useRef({ shown: picked, q, filters, sort, openId, freshMode });
  useEffect(() => {
    ui.current = { shown: picked, q, filters, sort, openId, freshMode };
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
        sessionStorage.setItem(memKey, JSON.stringify({ shown: shown ? [...shown] : null, q, filters, sort, open: openId, freshMode, ...spot }));
      } catch {}
    },
    [memKey],
  );
  useEffect(() => {
    let saved: { shown: string[] | null; q: string; filters: LeadFilterState; sort: SortKey; open?: string | null; freshMode?: FreshMode | null; y?: number; last?: string | null; top?: number } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(memKey) ?? "null");
    } catch {}
    const timers: ReturnType<typeof setTimeout>[] = [];
    let cancelled = false;
    const stop = () => (cancelled = true);
    if (saved) {
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from sessionStorage after hydration */
      setPicked(saved.shown ? new Set(saved.shown) : null);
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
    // ?lead=<id> (a shared link, an old person-page link, a new tab) opens that lead's quick view.
    const lead = new URLSearchParams(window.location.search).get("lead");
    if (lead) {
      setOpenId(lead);
      const url = new URL(window.location.href);
      url.searchParams.delete("lead");
      window.history.replaceState(window.history.state, "", url);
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
      if (!shown.has(fitOf(r))) continue;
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
      if (!shown.has(fitOf(r))) continue;
      for (const [m, cut] of cuts) if (m === "seen" ? isNew(r, cut, viewed) : isFresh(r, cut)) c[m]++;
    }
    return c;
  }, [rows, shown, fresh, viewed]);
  const againCount = useMemo(
    () => (againCutoff ? rows.filter((r) => shown.has(fitOf(r)) && isAgain(r, againCutoff)).length : 0),
    [rows, shown, againCutoff],
  );
  // The order you're looking at holds still when data refreshes under you (an enrich or Find email landing):
  // it only re-sorts when you change the sort, filters or search. New people go to the end until then.
  const [order, setOrder] = useState<{ key: string; pos: Map<string, number> } | null>(null);
  // A different set of people (a follower check or scan adding some) re-sorts too, so new people land in place, not at the end.
  const orderKey = JSON.stringify([optimistic.length, sort, sortAsc, filters, q, [...shown].sort(), cutoff, removedView, again]);
  const sorted = useMemo(() => {
    const needle = q.toLowerCase();
    const base: (a: AudienceItem, b: AudienceItem) => number = SORTS[sort].cmp;
    const cmp = sortAsc ? (a: AudienceItem, b: AudienceItem) => -base(a, b) : base;
    return rows
      .filter((r) => {
        if (!shown.has(fitOf(r))) return false;
        if (cutoff && !(freshMode === "seen" ? isNew(r, cutoff) : isFresh(r, cutoff))) return false;
        if (again && againCutoff && !isAgain(r, againCutoff)) return false;
        if (!passes(r, filters)) return false;
        if (!needle) return true;
        return `${r.username} ${r.name ?? ""} ${r.bio ?? ""} ${r.ai_role ?? ""} ${r.ai_company ?? ""}`.toLowerCase().includes(needle);
      })
      .sort(
        (a, b) =>
          // In Removed, people who engaged again come first.
          (removedView ? (b.reengaged ?? 0) - (a.reengaged ?? 0) : 0) || cmp(a, b) || byNum(fitKey, -1)(a, b) || byNum((r) => r.followers, -1)(a, b),
      );
  }, [rows, shown, q, sort, sortAsc, filters, removedView, cutoff, freshMode, again, againCutoff]);
  // Taken during render (React's "adjust state when an input changes" pattern), so the first paint is already in order.
  if (order?.key !== orderKey) setOrder({ key: orderKey, pos: new Map(sorted.map((r, i) => [r.account_id, i])) });
  const held = order?.key === orderKey ? order.pos : null;
  const visible = useMemo(() => {
    if (!held) return sorted;
    const at = (r: AudienceItem) => held.get(r.account_id) ?? Number.MAX_SAFE_INTEGER;
    return [...sorted].sort((a, b) => at(a) - at(b));
  }, [sorted, held]);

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
    markViewed(id);
    last.current = id;
    if (!reveal) return;
    // Stepping with the keyboard: bring the lead into view (centred) only if it isn't already fully visible.
    const el = document.getElementById(`lead-${id}`);
    const box = el?.getBoundingClientRect();
    if (el && box && (box.top < 0 || box.bottom > window.innerHeight)) el.scrollIntoView({ block: box.height > window.innerHeight ? "start" : "center" });
  }, [markViewed]);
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
  const leadHref = (id: string) => `${listPath}?lead=${encodeURIComponent(id)}`;
  const quick = (id: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    show(id);
  };

  const [panelOpen, setPanelOpen] = useState(false);
  const allSelected = visible.length > 0 && visible.every((r) => selected.has(r.account_id));
  const toggleOne = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const selectedRows = visible.filter((r) => selected.has(r.account_id));
  const enrichable = (list: AudienceItem[]) => list.filter((r) => r.source === "live" && !r.protected && !r.enrichment).map((r) => r.account_id);
  const panel = (
    <LeadPanel
      heading={heading}
      views={views}
      removedView={removedView}
      removedCount={removedCount}
      total={rows.length}
      fresh={
        fresh && !removedView
          ? { mode: freshMode, set: setFreshMode, counts: freshCounts, since: fresh.since, markSeen, marking, again: { on: again, set: setAgain, count: againCount } }
          : undefined
      }
      shown={shown}
      toggleFit={toggle}
      setFits={(k) => {
        hold();
        setShown(new Set(k));
      }}
      defaultFits={defaultShown}
      fitCounts={counts}
      filters={filters}
      setFilters={setFilters}
      signalCounts={signalCounts}
      hasFollows={rows.some((r) => r.followed_at)}
      posts={pickerPosts}
      showEnrichment={Boolean(enrich) || hasEnrichment}
      onRemoveNot={removedView ? undefined : () => act(rows.filter((r) => verdictOf(r) === "not").map((r) => r.account_id))}
      onClearAll={clearAll}
    />
  );

  return (
    <div className="flex min-w-0 items-start">
      {/* Filter panel: a column beside the table on wide screens, a drawer on narrow ones. */}
      <aside className="sticky top-12 hidden h-[calc(100dvh-3rem)] w-72 shrink-0 border-r border-border bg-white lg:block">{panel}</aside>
      {panelOpen && (
        <>
          <div className="fixed inset-0 z-40 bg-black/30 lg:hidden" onClick={() => setPanelOpen(false)} aria-hidden />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 bg-white shadow-xl lg:hidden">
            <button type="button" onClick={() => setPanelOpen(false)} aria-label="Close filters" className="absolute top-3 right-3 rounded p-1 text-muted-foreground hover:bg-muted">
              <X className="size-4" />
            </button>
            {panel}
          </aside>
        </>
      )}

      <div className="min-w-0 flex-1 px-4 pt-3 pb-24 md:px-5">
        {intro}
        <div className="mb-2 flex flex-wrap items-center gap-1.5 [&>*]:shrink-0">
          <button type="button" onClick={() => setPanelOpen(true)} className={cn(control, "lg:hidden")}>
            <SlidersHorizontal />
            Filters
          </button>
          <label className="relative min-w-48 flex-1 shrink! sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={q}
              onChange={(e) => {
                hold();
                setQ(e.target.value);
              }}
              placeholder="Search name, role, company, bio"
              data-list-search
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
            {!q && <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 font-sans text-[11px] text-muted-foreground sm:block">⌘K</kbd>}
          </label>
          <span className="px-1 text-xs text-muted-foreground tabular-nums">
            {visible.length} {visible.length === 1 ? "person" : "people"}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <SortMenu value={sort} reversed={sortAsc} onChange={chooseSort} hasEnrichment={hasEnrichment} />
            <CsvButton rows={visible} parse={enrichmentOf} />
            {enrich && !removedView && <EnrichButton ids={enrichable(visible)} config={enrich} label="Enrich" />}
          </div>
        </div>
        {narrowed && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Showing</span>
            {FIT_ORDER.filter((k) => shown.has(k)).map((k) => (
              <span key={k} className="rounded-md bg-muted px-1.5 leading-5">
                {FIT_LABEL[k]}
              </span>
            ))}
            {q && <span className="rounded-md bg-muted px-1.5 leading-5">“{q}”</span>}
            {freshMode && <span className="rounded-md bg-sky-50 px-1.5 leading-5 text-sky-800 ring-1 ring-sky-200 ring-inset">New · {FRESH_LABEL[freshMode]}</span>}
            {again && <span className="rounded-md bg-muted px-1.5 leading-5">Engaged again · last {AGAIN_DAYS} days</span>}
            {activeFilterCount(filters) > 0 && (
              <span className="rounded-md bg-muted px-1.5 leading-5">
                {activeFilterCount(filters)} more {activeFilterCount(filters) === 1 ? "filter" : "filters"}
              </span>
            )}
            <button type="button" onClick={clearAll} className="font-medium text-sky-700 hover:underline">
              Clear all
            </button>
          </div>
        )}

        {/* The table: one row per person, leading with what they did and on which post. */}
        <div
          ref={listRef}
          role="table"
          aria-label="Leads"
          style={minH ? { minHeight: minH } : undefined}
          className="rounded-lg border border-border bg-card text-[13px]"
        >
          <div
            role="row"
            className="sticky top-12 z-[5] hidden items-center rounded-t-lg border-b border-border bg-[#fafbfc] text-[11px] font-medium tracking-wide text-muted-foreground uppercase lg:grid lg:grid-cols-[36px_minmax(190px,1.1fr)_minmax(0,1.45fr)_168px_minmax(220px,1fr)_56px]"
          >
            <div role="columnheader" className="grid place-items-center py-2">
              <input
                type="checkbox"
                aria-label="Select all shown"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(visible.map((r) => r.account_id)))}
                className="size-3.5 cursor-pointer accent-foreground"
              />
            </div>
            <div role="columnheader" className="flex items-center justify-between gap-2 border-l border-border/60 px-3 py-2">
              <SortHead label="Person" align="left" active={sort === "name"} dir={sortAsc ? "desc" : "asc"} onSort={() => headerSort("name")} tip="Sort by name" />
              <SortHead label="Followers" active={sort === "followers" || sort === "followers_asc"} dir={(sort === "followers_asc") !== sortAsc ? "asc" : "desc"} onSort={() => headerSort(sort === "followers_asc" ? "followers_asc" : "followers")} />
            </div>
            <div role="columnheader" className="flex items-center border-l border-border/60 px-3 py-2">
              <SortHead label="What they did" align="left" active={sort === "signals"} dir={sortAsc ? "asc" : "desc"} onSort={() => headerSort("signals")} tip="Sort by how much they engaged" />
            </div>
            <div role="columnheader" className="flex items-center border-l border-border/60 px-3 py-2">
              <SortHead label="Fit" align="left" active={sort === "fit"} dir={sortAsc ? "asc" : "desc"} onSort={() => headerSort("fit")} tip="Sort by fit: your corrections first, then the AI score" />
            </div>
            <div role="columnheader" className="border-l border-border/60 px-3 py-2">Contact</div>
            <div role="columnheader" className="px-3 py-2"><span className="sr-only">Actions</span></div>
          </div>
          {visible.map((r) => {
            const v = verdictOf(r);
            const types = ENGAGEMENT_ORDER.filter((t) => r.types.split(",").includes(t));
            const writes = r.writes?.length
              ? r.writes
              : (r.wrote?.split("\n---\n").map((text) => ({ type: "reply", text, id: null, post: "" })) ?? []);
            const w = writes[0];
            const e = enrichmentOf(r);
            const postIds = r.post_ids ? r.post_ids.split(",") : [];
            const role = [r.ai_role, r.ai_company].filter(Boolean).join(" · ");
            const on = openId === r.account_id;
            const followAt = newFollowAt(r);
            return (
              <div
                key={r.account_id}
                id={`lead-${r.account_id}`}
                role="row"
                data-lead-card
                onClickCapture={() => {
                  last.current = r.account_id;
                  remember(true);
                }}
                onClick={(ev) => {
                  // The row opens the side panel; links, buttons and text selection keep their own behaviour.
                  if ((ev.target as Element).closest("a,button,input,label,select,textarea,details,[role=menu]")) return;
                  if (window.getSelection()?.toString()) return;
                  show(on ? null : r.account_id);
                }}
                aria-current={on || undefined}
                className={cn(
                  "group/lead group relative grid cursor-pointer grid-cols-[36px_minmax(0,1fr)] items-start border-b border-border/70 transition-colors last:rounded-b-lg last:border-b-0 lg:grid-cols-[36px_minmax(190px,1.1fr)_minmax(0,1.45fr)_168px_minmax(220px,1fr)_56px] lg:items-center",
                  on ? "bg-sky-50/80 shadow-[inset_2px_0_0_var(--color-sky-600)]" : selected.has(r.account_id) ? "bg-sky-50/40" : "hover:bg-muted/40",
                )}
              >
                <div role="cell" className="grid place-items-center self-stretch py-3">
                  <input
                    type="checkbox"
                    aria-label={`Select @${r.username}`}
                    checked={selected.has(r.account_id)}
                    onChange={() => toggleOne(r.account_id)}
                    className="size-3.5 cursor-pointer accent-foreground"
                  />
                </div>
                {/* Person */}
                <div role="cell" className="flex min-w-0 items-center gap-2.5 py-2.5 pr-3 lg:self-stretch lg:border-l lg:border-border/50 lg:pl-3">
                  <span className="relative shrink-0">
                    <Link href={leadHref(r.account_id)} onClick={quick(r.account_id)} className="block rounded-full hover:opacity-90" title="Quick view">
                      <Avatar src={r.avatar_url} name={r.username} size={32} />
                    </Link>
                    {badgeCutoff && isNew(r, badgeCutoff, viewed) && <NewBadge r={r} />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Link
                        href={leadHref(r.account_id)}
                        onClick={quick(r.account_id)}
                        className="truncate font-medium underline decoration-border underline-offset-[3px] hover:decoration-foreground"
                        title="Quick view"
                      >
                        {r.name ?? `@${r.username}`}
                      </Link>
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      <a href={`https://x.com/${r.username}`} target="_blank" rel="noreferrer" className="hover:text-sky-700 hover:underline" title="Open their X profile">
                        @{r.username}
                      </a>
                      {r.followers != null && <> · {compact(r.followers)}</>}
                      {role ? <> · {role}</> : r.bio ? <> · {decodeEntities(r.bio)}</> : null}
                    </div>
                  </div>
                  {/* Narrow screens: the fit sits on the person line. */}
                  <div className="lg:hidden">
                    {removedView ? null : r.ai_verdict ? (
                      <VerdictMenu value={v} ai={r.ai_verdict as Verdict} score={r.ai_score} corrected={Boolean(r.user_verdict)} onChange={(k) => correct(r, k)} />
                    ) : null}
                  </div>
                </div>
                {/* What they did, on which post, in their words */}
                <div role="cell" className="col-start-2 min-w-0 pr-3 pb-2.5 lg:col-start-auto lg:self-stretch lg:border-l lg:border-border/50 lg:py-2.5 lg:pl-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                    {/* Signals as quiet X-style icons, strongest first; hover names each one. */}
                    <span className="inline-flex items-center gap-1.5">
                      {SIGNAL_ORDER.filter((t) => types.includes(t)).map((t) => {
                        const E = ENGAGEMENT[t];
                        const tip =
                          t === "follow"
                            ? followAt
                              ? `Followed you: first seen ${shortDate(followAt)}. X doesn’t give the exact follow date.`
                              : "Follows you: already following when tracking started."
                            : E.label;
                        return (
                          <span key={t} data-tip={tip} aria-label={tip} className="inline-flex size-4 items-center justify-center text-foreground/55">
                            <E.icon className="size-3.5" strokeWidth={2.25} />
                          </span>
                        );
                      })}
                    </span>
                    {postLabels && postIds.length === 1 && (
                      <span className="min-w-0 truncate" title={postLabels[postIds[0]] ?? undefined}>
                        on {postLabels[postIds[0]] ?? "1 post"}
                      </span>
                    )}
                    {postLabels && postIds.length > 1 && (
                      <span
                        data-tip={postIds.map((p) => postLabels[p] ?? p).join("\n")}
                        className="inline-flex h-[18px] items-center rounded bg-muted px-1.5 text-[11px] font-medium text-foreground/65"
                      >
                        {postIds.length} posts
                      </span>
                    )}
                    {r.via && !(postLabels && postIds.length === 1) && <ViaBadge via={r.via} />}
                    {!postLabels && <TrailBadge r={r} />}
                    {againCutoff && !removedView && isAgain(r, againCutoff) && <AgainBadge r={r} />}
                    {removedView && r.reengaged ? <span className="font-medium text-amber-700">Engaged again</span> : null}
                    {removedView && r.removed_at && <span>Archived {fmtShort(r.removed_at)}</span>}
                  </div>
                  {w &&
                    (r.source === "live" && w.post ? (
                      <a
                        href={writeHref(r.username, w)}
                        target="_blank"
                        rel="noreferrer"
                        title={`Open this ${w.type} on X`}
                        className="mt-1 line-clamp-2 border-l-2 border-border pl-2 text-[13px] leading-snug text-foreground/85 hover:underline"
                      >
                        {tweetText(w.text)}
                      </a>
                    ) : (
                      <p className="mt-1 line-clamp-2 border-l-2 border-border pl-2 text-[13px] leading-snug text-foreground/85">{tweetText(w.text)}</p>
                    ))}
                  {writes.length > 1 && <div className="pl-2.5 text-[11px] text-muted-foreground">+{writes.length - 1} more</div>}
                  {!w && r.ai_reason && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground" title={r.ai_reason}>
                      {r.ai_reason}
                    </p>
                  )}
                </div>
                {/* Fit */}
                <div role="cell" className="hidden lg:block lg:self-stretch lg:border-l lg:border-border/50 lg:px-3 lg:py-2.5" title={r.ai_reason ?? undefined}>
                  {removedView ? (
                    <button
                      type="button"
                      onClick={() => act([r.account_id])}
                      className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium ring-1 ring-border ring-inset hover:bg-muted"
                      title="Put them back in your leads"
                    >
                      <RotateCcw className="size-3" />
                      Restore
                    </button>
                  ) : r.ai_verdict ? (
                    <span className="inline-flex items-center gap-1.5">
                      <VerdictMenu value={v} ai={r.ai_verdict as Verdict} score={r.ai_score} corrected={Boolean(r.user_verdict)} onChange={(k) => correct(r, k)} />
                      <OtherFitMarks fits={r.other_fits} />
                    </span>
                  ) : r.protected ? (
                    <span className="text-xs text-muted-foreground" data-tip="Private account: X hides their bio and posts, so there's nothing to score.">
                      Private
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      Not scored
                      <OtherFitMarks fits={r.other_fits} />
                    </span>
                  )}
                </div>
                {/* Contact */}
                <div role="cell" className="col-start-2 min-w-0 pr-3 pb-2.5 lg:col-start-auto lg:self-stretch lg:border-l lg:border-border/50 lg:py-2.5 lg:pl-3">
                  <ContactCell r={r} e={e} enrich={removedView ? undefined : enrich} />
                  <EnrichProgress id={r.account_id} inline />
                </div>
                {/* Row actions */}
                <div
                  role="cell"
                  className={cn(
                    "absolute top-2 right-2 flex items-center gap-0.5 transition-opacity lg:static lg:justify-end lg:self-stretch lg:px-1.5",
                    "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/lead:opacity-100 [@media(hover:hover)]:focus-within:opacity-100",
                    on && "[@media(hover:hover)]:opacity-100",
                  )}
                >
                  {r.source === "live" && <OpenOnX username={r.username} />}
                  {!removedView && (
                    <Tip label="Archive: hide from your leads (restore any time)">
                      <button type="button" onClick={() => act([r.account_id])} aria-label="Archive" className={ICON_BUTTON}>
                        <Archive className="size-3.5" />
                      </button>
                    </Tip>
                  )}
                </div>
              </div>
            );
          })}
          {visible.length === 0 && (
            <div data-empty className="flex flex-col items-center px-5 py-14 text-center">
              <SearchX className="mb-2.5 size-5 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                {removedView && !rows.length
                  ? "Nothing archived"
                  : shown.size === 0
                    ? "No fit is ticked"
                    : again && !q && activeFilterCount(filters) === 0
                      ? `Nobody came back in the last ${AGAIN_DAYS} days`
                      : freshMode && !q && activeFilterCount(filters) === 0
                      ? freshMode === "seen"
                        ? "You're all caught up"
                        : `Nobody new in the ${FRESH_LABEL[freshMode].toLowerCase()}`
                      : "No leads match these filters"}
              </p>
              <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
                {removedView && !rows.length
                  ? "Leads you archive show up here, ready to restore."
                  : shown.size === 0
                    ? "Tick Qualified, Maybe or another fit in the panel to see people."
                    : freshMode === "seen" && !q && activeFilterCount(filters) === 0
                      ? "New people show up here after a scan or an auto-monitor run."
                      : "Try removing a filter, or clear them all."}
              </p>
              {narrowed && !(removedView && !rows.length) && (
                <button type="button" onClick={clearAll} className={cn(control, "mt-4")}>
                  <X />
                  Clear filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Floating bar for the selection (Instantly style). */}
      {selected.size > 0 && (
        <div className="fixed bottom-5 left-1/2 z-30 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-nowrap items-center gap-1.5 overflow-x-auto rounded-xl bg-zinc-900 py-1.5 pr-1.5 pl-4 text-sm whitespace-nowrap text-white shadow-[0_10px_30px_-8px_rgba(0,0,0,0.45)] [scrollbar-width:none] [&>*]:shrink-0">
          <span className="font-medium tabular-nums">{selected.size} selected</span>
          {visible.length > selected.size && (
            <button type="button" onClick={() => setSelected(new Set(visible.map((r) => r.account_id)))} className="hidden px-1.5 text-white/70 hover:text-white sm:inline">
              Select all {visible.length}
            </button>
          )}
          <button type="button" onClick={() => setSelected(new Set())} className="px-1.5 text-white/70 hover:text-white">
            Clear
          </button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <CsvButton rows={selectedRows} parse={enrichmentOf} label="Export" className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 font-medium ring-1 ring-white/15 ring-inset hover:bg-white/15 disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:text-white/70" />
          <button
            type="button"
            onClick={() => act([...selected])}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/10 px-3 font-medium ring-1 ring-white/15 ring-inset hover:bg-white/15"
          >
            {removedView ? <RotateCcw className="size-3.5" /> : <Archive className="size-3.5" />}
            {removedView ? "Restore" : "Archive"}
          </button>
          {enrich && !removedView && (() => {
            const live = selectedRows.filter((r) => r.source === "live" && !r.protected);
            // Only leads whose email search hasn't already run to the end: a repeat would just spend again.
            const noEmail = live
              .filter((r) => {
                const e = enrichmentOf(r);
                return !e || canFindEmail(emailState(e), e.domain, e);
              })
              .map((r) => r.account_id);
            const noLinkedIn = live.filter((r) => canFindLinkedIn(enrichmentOf(r))).map((r) => r.account_id);
            const notEnriched = enrichable(selectedRows);
            return (
              <div className="flex flex-nowrap items-center gap-1.5 [&_button]:h-8 [&_button]:rounded-lg [&_button]:border-white/15 [&_button]:bg-white/10 [&_button]:text-white [&_button]:hover:bg-white/15 [&_svg]:text-white/70">
                {noEmail.length > 0 && <EnrichButton ids={noEmail} config={enrich} fields={["email"]} label={`Find ${noEmail.length === 1 ? "email" : `${noEmail.length} emails`}`} />}
                {noLinkedIn.length > 0 && <EnrichButton ids={noLinkedIn} config={enrich} fields={["linkedin"]} label={`Find LinkedIn${noLinkedIn.length > 1 ? ` (${noLinkedIn.length})` : ""}`} />}
                {notEnriched.length > 0 && (
                  <span className="[&_button]:border-sky-500 [&_button]:bg-sky-600 [&_button]:hover:bg-sky-500 [&_svg]:text-white">
                    <EnrichButton ids={notEnriched} config={enrich} label={`Enrich ${notEnriched.length}`} />
                  </span>
                )}
              </div>
            );
          })()}
        </div>
      )}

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

const FIT_ORDER = ["qualified", "maybe", "not", "unscored", "private"];
const FIT_LABEL: Record<string, string> = { qualified: "Qualified", maybe: "Maybe", not: "Not a fit", unscored: "Not scored", private: "Private" };

/** Email if we have it; otherwise the next step to get it, priced on the button. */
function ContactCell({ r, e, enrich }: { r: AudienceItem; e: EnrichmentView | null; enrich?: EnrichConfig }) {
  const site = websiteFor(r);
  const host = site && domainOf(site);
  const s = e ? emailState(e) : null;
  if (s && s.email !== null) return <EmailChip s={s} stack />;
  const domain = e?.domain ?? host ?? null;
  const canFind = enrich && r.source === "live" && !r.protected && (!s || canFindEmail(s, domain, e));
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {canFind ? (
        <FindFieldButton id={r.account_id} field="email" config={enrich} enriched={Boolean(e)} inbox={Boolean(s && emailButtonInbox(s))} />
      ) : s ? (
        <span className="text-xs text-muted-foreground">{noEmailText(s, domain)}</span>
      ) : null}
      <div className="flex min-w-0 max-w-full items-center gap-2">
        {e && e.status !== "error" && <EnrichedMark e={e} />}
        {e?.domain ? (
          <SiteLink site={`https://${e.domain}`} host={e.domain} />
        ) : host ? (
          <SiteLink site={site!} host={host} />
        ) : (
          !canFind && !s && <span className="text-xs text-muted-foreground/70">No website</span>
        )}
      </div>
    </div>
  );
}

/** Shown only while there's no email: their company was already checked (on any post): saved per person, so seeing them again costs nothing. */
function EnrichedMark({ e }: { e: EnrichmentView }) {
  const verdict = { passed: "passed your pass score", below_threshold: "below your pass score", discarded: "ruled out by your rules", no_website: "no company website found", error: "" }[e.status];
  return (
    <span
      title={`Company already checked${e.company_name ? `: ${e.company_name}` : ""}, ${verdict}. Saved for this person, so it isn't run or charged again. ${e.email_outcome === "not_asked" || !e.email_outcome ? "Their email hasn't been looked up yet: use Find email." : "No email was found for them."}`}
      className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-emerald-700"
    >
      <BadgeCheck className="size-3.5" />
      Company checked
    </span>
  );
}

function SiteLink({ site, host }: { site: string; host: string }) {
  return (
    <a href={site} target="_blank" rel="noreferrer nofollow" title={site} className="inline-flex max-w-full items-center gap-1 truncate text-xs text-sky-700 hover:underline">
      <span className="truncate">{host}</span>
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

const fmtShort = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
/** "via @eightsleep": the lead came from scanning a competitor's post. */
function ViaBadge({ via }: { via: string }) {
  const hs = via.split(",");
  return (
    <span
      className="inline-flex items-center"
      title={`Engaged with ${hs.map((h) => `@${h}`).join(", ")}'s post${hs.length > 1 ? "s" : ""} (competitor)`}
    >
      via {hs.length > 2 ? `@${hs[0]} +${hs.length - 1}` : hs.map((h) => `@${h}`).join(", ")}
    </span>
  );
}

/** "Engaged with 4 of your posts since Mar 2": shown only for people who keep coming back. */
function TrailBadge({ r }: { r: AudienceItem }) {
  if (!r.trail_posts || r.trail_posts < 2) return null;
  const since = r.first_seen ? new Date(r.first_seen).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : null;
  const wrote = (r.trail_replies ?? 0) + (r.trail_quotes ?? 0);
  const tip = `Engaged with ${r.trail_posts} of your posts${since ? ` since ${since}` : ""}${wrote ? `, ${wrote} repl${wrote === 1 ? "y or quote" : "ies or quotes"}` : ""}. Open the row to see the trail.`;
  return (
    <span data-tip={tip} className="inline-flex h-[18px] items-center rounded bg-muted px-1.5 text-[11px] font-medium text-foreground/65">
      {r.trail_posts} posts
    </span>
  );
}

/** A known person who engaged again lately: quiet, no blue, with when on hover. */
function AgainBadge({ r }: { r: AudienceItem }) {
  return (
    <span
      suppressHydrationWarning
      data-tip={`Engaged again ${fmtWhen(r.last_found_at!)}\nFirst found ${fmtWhen(r.found_at!)}`}
      className="inline-flex h-[18px] items-center gap-1 rounded bg-muted px-1.5 text-[11px] font-medium text-foreground/65"
    >
      <RotateCcw className="size-3" />
      Again
    </span>
  );
}

/**
 * New since your last check: a blue dot in one fixed spot, the avatar's top-left corner (like unread mail),
 * so it never moves with the length of a name. Only people seen for the first time get it.
 */
function NewBadge({ r }: { r: AudienceItem }) {
  return (
    <span
      suppressHydrationWarning
      role="img"
      aria-label="New"
      data-tip={`New: first found ${fmtWhen(r.found_at!)}`}
      className="absolute -top-0.5 -left-0.5 size-3 rounded-full bg-sky-600 ring-2 ring-white"
    />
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
function SortMenu({ value, reversed, onChange, hasEnrichment }: { value: SortKey; reversed?: boolean; onChange: (k: SortKey) => void; hasEnrichment: boolean }) {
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
        {reversed && <span className="text-muted-foreground">(reversed)</span>}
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
