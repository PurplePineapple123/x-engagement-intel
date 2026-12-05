"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Activity, BarChart3, CheckCheck, ChevronDown, Archive, FileText, Mail, RotateCcw, Sparkle, Sparkles, Star, UserCheck, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover } from "@/components/ui/popover";
import type { LeadFilterState } from "./lead-filters";
import { PostPicker, type PickerPost } from "./post-picker";

export type FreshMode = "seen" | "24h" | "7d";
export const FRESH_LABEL: Record<FreshMode, string> = { seen: "Since last check", "24h": "Last 24h", "7d": "Last 7 days" };

const FITS = [
  { value: "qualified", label: "Qualified", dot: "bg-emerald-500" },
  { value: "maybe", label: "Maybe", dot: "bg-amber-400" },
  { value: "not", label: "Not a fit", dot: "bg-zinc-400" },
  { value: "unscored", label: "Not scored", dot: "bg-zinc-200" },
  { value: "private", label: "Private", dot: "bg-zinc-200" },
];
const SIGNALS = [
  { value: "follow", label: "Followed you" },
  { value: "reply", label: "Replied" },
  { value: "quote", label: "Quoted" },
  { value: "repost", label: "Reposted" },
  { value: "like", label: "Liked" },
];
const BANDS = [
  { label: "Any", min: 0, max: null },
  { label: "Under 1K", min: 0, max: 999 },
  { label: "1K+", min: 1_000, max: null },
  { label: "10K+", min: 10_000, max: null },
  { label: "100K+", min: 100_000, max: null },
] as const;
const SCORES = [0, 50, 70, 90];
const FOLLOWED = [
  ["any", "Any"],
  ["yes", "Follows you"],
  ["7", "New this week"],
  ["30", "New this month"],
] as const;
const ENRICHMENT = [
  ["any", "Any"],
  ["passed", "Passed the company check"],
  ["enriched", "Enriched"],
  ["not", "Not enriched yet"],
] as const;

export interface PanelProps {
  /** Shown at the top of the panel ("Leads"); left out on a post's page. */
  heading?: string;
  views: boolean;
  removedView: boolean;
  removedCount: number;
  total: number;
  /** The New view, when this list tracks new leads. */
  fresh?: { mode: FreshMode | null; set: (m: FreshMode | null) => void; counts: Record<FreshMode, number>; since: string; markSeen: () => void; marking: boolean;
    /** Known people who engaged again lately (another post, or a reply after a like). */
    again: { on: boolean; set: (on: boolean) => void; count: number } };
  shown: Set<string>;
  toggleFit: (k: string) => void;
  setFits: (k: string[]) => void;
  defaultFits: string[];
  fitCounts: Record<string, number>;
  filters: LeadFilterState;
  setFilters: (f: LeadFilterState) => void;
  signalCounts: Record<string, number>;
  hasFollows: boolean;
  posts?: PickerPost[];
  showEnrichment: boolean;
  onRemoveNot?: () => void;
  onClearAll: () => void;
}

/**
 * The lead filters as a panel of named sections (Apollo / Instantly style): each section shows how many
 * of its options are on with an ×, closed sections list what's picked as tags, and choices inside a
 * section are OR while sections combine as AND.
 */
export function LeadPanel(p: PanelProps) {
  const f = p.filters;
  const set = (patch: Partial<LeadFilterState>) => p.setFilters({ ...f, ...patch });
  const fitOn = !(p.shown.size === p.defaultFits.length && p.defaultFits.every((k) => p.shown.has(k)));
  const band = BANDS.findIndex((b) => b.min === f.minFollowers && b.max === f.maxFollowers);
  const postIds = f.post ? f.post.split(",").filter(Boolean) : [];
  const sections: Section[] = [
    {
      id: "fit",
      title: "Fit",
      icon: Star,
      count: fitOn ? p.shown.size : 0,
      clear: () => p.setFits(p.defaultFits),
      tags: fitOn ? FITS.filter((x) => p.shown.has(x.value)).map((x) => ({ label: x.label, drop: () => p.toggleFit(x.value) })) : [],
      body: (
        <>
          {FITS.filter((x) => (x.value !== "unscored" && x.value !== "private") || p.fitCounts[x.value] > 0).map((x) => (
            <Check key={x.value} on={p.shown.has(x.value)} onChange={() => p.toggleFit(x.value)} count={p.fitCounts[x.value]}>
              <span className={cn("size-2 rounded-full", x.dot)} />
              {x.label}
            </Check>
          ))}
          {p.onRemoveNot && p.fitCounts.not > 0 && <RemoveNot n={p.fitCounts.not} onConfirm={p.onRemoveNot} />}
        </>
      ),
    },
    {
      id: "signal",
      title: "Signal",
      icon: Activity,
      count: f.signals.length + Number(f.multiPost),
      clear: () => set({ signals: [], multiPost: false }),
      tags: [
        ...SIGNALS.filter((s) => f.signals.includes(s.value)).map((s) => ({ label: s.label, drop: () => set({ signals: f.signals.filter((x) => x !== s.value) }) })),
        ...(f.multiPost ? [{ label: "On 2+ posts", drop: () => set({ multiPost: false }) }] : []),
      ],
      body: (
        <>
          {SIGNALS.filter((s) => s.value !== "follow" || p.hasFollows).map((s) => (
            <Check
              key={s.value}
              on={f.signals.includes(s.value)}
              onChange={() => set({ signals: f.signals.includes(s.value) ? f.signals.filter((x) => x !== s.value) : [...f.signals, s.value] })}
              count={p.signalCounts[s.value]}
            >
              {s.label}
            </Check>
          ))}
          <Check on={f.multiPost} onChange={() => set({ multiPost: !f.multiPost })}>
            Engaged on 2+ posts
          </Check>
        </>
      ),
    },
    ...(p.posts && p.posts.length > 1
      ? [
          {
            id: "post",
            title: "Post",
            icon: FileText,
            count: postIds.length,
            clear: () => set({ post: "" }),
            tags: postIds.map((id) => ({ label: p.posts!.find((x) => x.id === id)?.label ?? "One post", drop: () => set({ post: postIds.filter((x) => x !== id).join(",") }) })),
            body: <PostPicker posts={p.posts} value={postIds} onChange={(ids) => set({ post: ids.join(",") })} />,
          } satisfies Section,
        ]
      : []),
    ...(p.hasFollows
      ? [
          {
            id: "follows",
            title: "Follows you",
            icon: UserCheck,
            count: Number((f.followed ?? "any") !== "any"),
            clear: () => set({ followed: "any" }),
            tags: (f.followed ?? "any") !== "any" ? [{ label: FOLLOWED.find((x) => x[0] === f.followed)![1], drop: () => set({ followed: "any" }) }] : [],
            body: <Radios name="followed" options={FOLLOWED.map((x) => x[1])} value={FOLLOWED.findIndex((x) => x[0] === (f.followed ?? "any"))} onChange={(i) => set({ followed: FOLLOWED[i][0] })} />,
          } satisfies Section,
        ]
      : []),
    {
      id: "contact",
      title: "Contact",
      icon: Mail,
      count: Number(f.email) + Number(f.website),
      clear: () => set({ email: false, website: false }),
      tags: [
        ...(f.email ? [{ label: "Has email", drop: () => set({ email: false }) }] : []),
        ...(f.website ? [{ label: "Has website", drop: () => set({ website: false }) }] : []),
      ],
      body: (
        <>
          {p.showEnrichment && (
            <Check on={f.email} onChange={() => set({ email: !f.email })}>
              Has email
            </Check>
          )}
          <Check on={f.website} onChange={() => set({ website: !f.website })}>
            Has website
          </Check>
        </>
      ),
    },
    {
      id: "followers",
      title: "Followers",
      icon: Users,
      count: Number(band !== 0),
      clear: () => set({ minFollowers: 0, maxFollowers: null }),
      tags: band > 0 ? [{ label: `${BANDS[band].label} followers`, drop: () => set({ minFollowers: 0, maxFollowers: null }) }] : [],
      body: <Radios name="followers" options={BANDS.map((b) => b.label)} value={Math.max(0, band)} onChange={(i) => set({ minFollowers: BANDS[i].min, maxFollowers: BANDS[i].max })} />,
    },
    {
      id: "score",
      title: "Fit score",
      icon: BarChart3,
      count: Number(f.minScore > 0),
      clear: () => set({ minScore: 0 }),
      tags: f.minScore > 0 ? [{ label: `Score ${f.minScore}+`, drop: () => set({ minScore: 0 }) }] : [],
      body: <Radios name="score" options={SCORES.map((s) => (s ? `${s} or higher` : "Any"))} value={Math.max(0, SCORES.indexOf(f.minScore))} onChange={(i) => set({ minScore: SCORES[i] })} />,
    },
    ...(p.showEnrichment
      ? [
          {
            id: "enrichment",
            title: "Enrichment",
            icon: Sparkles,
            count: Number(f.enrichment !== "any"),
            clear: () => set({ enrichment: "any" }),
            tags: f.enrichment !== "any" ? [{ label: ENRICHMENT.find((x) => x[0] === f.enrichment)![1], drop: () => set({ enrichment: "any" }) }] : [],
            body: <Radios name="enrichment" options={ENRICHMENT.map((x) => x[1])} value={ENRICHMENT.findIndex((x) => x[0] === f.enrichment)} onChange={(i) => set({ enrichment: ENRICHMENT[i][0] })} />,
          } satisfies Section,
        ]
      : []),
  ];
  const active = sections.reduce((a, s) => a + s.count, 0);
  const [open, setOpen] = useState<Set<string>>(() => new Set(["fit", "signal"]));
  const flip = (id: string) =>
    setOpen((o) => {
      const n = new Set(o);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <div className="flex h-full flex-col text-[13px]">
      {(p.heading || p.views) && (
        <div className="px-3 pt-4 pb-3">
          {p.heading && <h1 className="mb-2.5 px-1 text-lg font-semibold tracking-tight">{p.heading}</h1>}
          {p.views && <Views {...p} />}
        </div>
      )}
      <div className={cn("mb-2 flex h-[18px] items-center gap-2 px-4 text-xs leading-[18px] font-medium text-muted-foreground", p.heading || p.views ? "mt-1" : "mt-4")}>
        Filters
        {active > 0 && (
          <button
            type="button"
            onClick={p.onClearAll}
            title="Clear all filters"
            className="inline-flex items-center gap-1 rounded-full bg-foreground px-2 text-[11.5px] leading-[18px] font-medium text-background tabular-nums hover:bg-foreground/85"
          >
            {active}
            <X className="size-3" />
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {sections.map((s) => {
          const isOpen = open.has(s.id);
          const Icon = s.icon;
          return (
            <div key={s.id} className="border-t border-border/70">
              <div className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => flip(s.id)}
                  aria-expanded={isOpen}
                  className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pr-2 pl-4 text-left font-medium text-foreground/90 hover:bg-muted/50"
                >
                  {s.count > 0 && <span className="absolute left-1.5 size-1.5 rounded-full bg-sky-600" />}
                  <Icon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{s.title}</span>
                  <ChevronDown className={cn("ml-auto size-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                </button>
                {s.count > 0 && (
                  <button
                    type="button"
                    onClick={s.clear}
                    title={`Clear ${s.title}`}
                    className="absolute right-10 inline-flex items-center gap-1 rounded-md bg-muted px-1.5 text-[11.5px] leading-5 tabular-nums hover:bg-border"
                  >
                    {s.count}
                    <X className="size-3 text-muted-foreground" />
                  </button>
                )}
              </div>
              {!isOpen && s.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 pr-4 pb-2.5 pl-10">
                  {s.tags.map((t) => (
                    <span key={t.label} className="inline-flex max-w-full items-center gap-1 rounded-md bg-foreground px-1.5 text-[11.5px] leading-5 text-background">
                      <span className="truncate">{t.label}</span>
                      <button type="button" onClick={t.drop} aria-label={`Remove ${t.label}`} className="opacity-70 hover:opacity-100">
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {isOpen && <div className="space-y-0.5 pr-4 pb-3 pl-10">{s.body}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Section = {
  id: string;
  title: string;
  icon: typeof Star;
  count: number;
  clear: () => void;
  tags: { label: string; drop: () => void }[];
  body: React.ReactNode;
};

/** All / New / Removed, with counts. */
/** The panel's views as a short list (All leads, New, Removed), one line each with its count. */
function Views(p: PanelProps) {
  const fresh = p.fresh;
  const row = (on: boolean) =>
    cn(
      "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left transition-colors",
      on ? "bg-muted font-medium text-foreground" : "text-foreground/80 hover:bg-muted/60 hover:text-foreground",
    );
  const n = (v: number, strong?: boolean) => (
    <span className={cn("ml-auto text-xs tabular-nums", strong ? "font-semibold text-sky-700" : "text-muted-foreground")}>{v}</span>
  );
  const newOn = Boolean(fresh?.mode) && !p.removedView;
  return (
    <nav className="space-y-0.5" aria-label="Views">
      {p.removedView ? (
        <Link href="/audience" className={row(false)}>
          <Users className="size-4 text-muted-foreground" /> All leads
        </Link>
      ) : (
        <button type="button" onClick={() => { fresh?.set(null); fresh?.again.set(false); }} className={row(!fresh?.mode && !fresh?.again.on)}>
          <Users className="size-4 text-muted-foreground" /> All leads {n(p.total)}
        </button>
      )}
      {fresh && !p.removedView ? (
        <button type="button" onClick={() => fresh.set(fresh.mode ? null : "seen")} className={row(newOn)} title="People seen for the first time since you last checked">
          <Sparkle className="size-4 text-muted-foreground" /> New {n(fresh.counts.seen, fresh.counts.seen > 0)}
        </button>
      ) : (
        <Link href="/audience" className={row(false)}>
          <Sparkle className="size-4 text-muted-foreground" /> New
        </Link>
      )}
      {newOn && fresh && <FreshBox fresh={fresh} />}
      {fresh && !p.removedView && (
        <button
          type="button"
          onClick={() => fresh.again.set(!fresh.again.on)}
          className={row(fresh.again.on)}
          title="People you already had who engaged again in the last 7 days: another post, or a reply after a like"
        >
          <RotateCcw className="size-4 text-muted-foreground" /> Engaged again {n(fresh.again.count)}
        </button>
      )}
      {p.removedView ? (
        <span className={row(true)}>
          <Archive className="size-4 text-muted-foreground" /> Archived {n(p.total)}
        </span>
      ) : (
        <Link href="/audience/removed" className={row(false)} title="Leads you archived. Restore them any time.">
          <Archive className="size-4 text-muted-foreground" /> Archived {n(p.removedCount)}
        </Link>
      )}
    </nav>
  );
}

/** Under New: which window counts as new (one select), and Mark all seen. One line each, no nested segments. */
function FreshBox({ fresh }: { fresh: NonNullable<PanelProps["fresh"]> }) {
  return (
    <div className="space-y-1.5 py-1.5 pr-1 pl-8 text-xs">
      <label className="flex items-center gap-2 text-muted-foreground">
        Found since
        <select
          value={fresh.mode ?? "seen"}
          onChange={(e) => fresh.set(e.target.value as FreshMode)}
          className="h-7 min-w-0 flex-1 rounded-md border border-border bg-card px-1.5 text-xs text-foreground outline-none focus:ring-2 focus:ring-ring/40"
        >
          {(Object.keys(FRESH_LABEL) as FreshMode[]).map((m) => (
            <option key={m} value={m}>
              {m === "seen" ? "your last check" : FRESH_LABEL[m].toLowerCase()} ({fresh.counts[m]})
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        onClick={fresh.markSeen}
        disabled={fresh.marking || fresh.counts.seen === 0}
        title="Clear every New badge now. New also clears on its own when you open a lead or leave this page."
        className="inline-flex items-center gap-1.5 font-medium text-foreground/80 hover:text-foreground hover:underline disabled:opacity-50 disabled:hover:no-underline"
      >
        <CheckCheck className="size-3.5" />
        {fresh.marking ? "Marking…" : "Mark all seen"}
      </button>
    </div>
  );
}

function Check({ on, onChange, count, children }: { on: boolean; onChange: () => void; count?: number; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 py-1 text-foreground/85 hover:text-foreground">
      <input type="checkbox" checked={on} onChange={onChange} className="size-3.5 cursor-pointer accent-foreground" />
      <span className="flex min-w-0 items-center gap-1.5">{children}</span>
      {count != null && <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>}
    </label>
  );
}

/** One choice from a short list, laid out like the checkboxes in the other sections. */
function Radios({ name, options, value, onChange }: { name: string; options: readonly string[]; value: number; onChange: (i: number) => void }) {
  return (
    <div role="radiogroup">
      {options.map((o, i) => (
        <label key={o} className="flex cursor-pointer items-center gap-2 py-1 text-foreground/85 hover:text-foreground">
          <input type="radio" name={name} checked={value === i} onChange={() => onChange(i)} className="size-3.5 cursor-pointer accent-foreground" />
          <span className="min-w-0 truncate">{o}</span>
        </label>
      ))}
    </div>
  );
}

function RemoveNot({ n, onConfirm }: { n: number; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const people = `${n} ${n === 1 ? "person" : "people"}`;
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen((o) => !o)} className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
        Archive all Not a fit…
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="start" className="w-80 rounded-xl border border-border bg-card p-4 shadow-lg">
        <div className="text-sm font-medium">Archive {people} marked Not a fit?</div>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          They leave your leads and every post, stay out of rescans, and won&apos;t be scored by AI again. Restore them any time from Archived.
        </p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className="h-8 rounded-md px-3 text-sm text-muted-foreground hover:text-foreground">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onConfirm();
            }}
            className="h-8 rounded-md bg-foreground px-3 text-sm font-medium text-background hover:bg-foreground/90"
          >
            Archive {n}
          </button>
        </div>
      </Popover>
    </>
  );
}
