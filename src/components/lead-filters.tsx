"use client";

import { useState } from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LeadFilterState {
  minFollowers: number;
  maxFollowers: number | null;
  signals: string[];
  multiPost: boolean;
  post: string;
  website: boolean;
  enrichment: "any" | "enriched" | "not" | "passed";
  email: boolean;
  minScore: number;
  /** Follows you: any time, or newly followed within the last 7 / 30 days. */
  followed: "any" | "yes" | "7" | "30";
}

export const NO_FILTERS: LeadFilterState = {
  minFollowers: 0,
  maxFollowers: null,
  signals: [],
  multiPost: false,
  post: "",
  website: false,
  enrichment: "any",
  email: false,
  minScore: 0,
  followed: "any",
};

export function activeFilterCount(f: LeadFilterState) {
  return (
    Number(f.minFollowers > 0 || f.maxFollowers != null) +
    Number(f.signals.length > 0) +
    Number(f.multiPost) +
    Number(Boolean(f.post)) +
    Number(f.website) +
    Number(f.enrichment !== "any") +
    Number(f.email) +
    Number(f.minScore > 0) +
    Number((f.followed ?? "any") !== "any")
  );
}

const FOLLOWER_BANDS: { label: string; min: number; max: number | null }[] = [
  { label: "Any", min: 0, max: null },
  { label: "Under 1K", min: 0, max: 999 },
  { label: "1K+", min: 1_000, max: null },
  { label: "10K+", min: 10_000, max: null },
  { label: "100K+", min: 100_000, max: null },
];
const SIGNALS = [
  { value: "reply", label: "Replied" },
  { value: "quote", label: "Quoted" },
  { value: "repost", label: "Reposted" },
  { value: "like", label: "Liked" },
];
const SCORES = [0, 50, 70, 90];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs",
        on ? "border-foreground bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] items-start gap-3 py-2">
      <div className="pt-1 text-xs font-medium text-muted-foreground">{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

/** Compact "Filters" button that opens a panel of extra lead filters. */
export function LeadFilters({
  value,
  onChange,
  posts,
  showEnrichment,
}: {
  value: LeadFilterState;
  onChange: (f: LeadFilterState) => void;
  posts?: { id: string; label: string }[];
  showEnrichment: boolean;
}) {
  const [open, setOpen] = useState(false);
  const n = activeFilterCount(value);
  const set = (patch: Partial<LeadFilterState>) => onChange({ ...value, ...patch });
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "inline-flex h-9 items-center gap-2 rounded-lg border bg-card px-3 text-sm",
          n ? "border-foreground/30 text-foreground" : "border-border text-muted-foreground hover:text-foreground",
        )}
      >
        <SlidersHorizontal className="size-4" />
        Filters
        {n > 0 && <span className="rounded-full bg-foreground px-1.5 text-xs text-background tabular-nums">{n}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-2 w-[440px] max-w-[calc(100vw-2rem)] rounded-xl border border-border bg-card p-4 shadow-lg">
            <div className="mb-1 flex items-center justify-between">
              <div className="text-sm font-medium">Filters</div>
              <div className="flex items-center gap-2">
                {n > 0 && (
                  <button type="button" onClick={() => onChange(NO_FILTERS)} className="text-xs text-muted-foreground hover:text-foreground">
                    Clear all
                  </button>
                )}
                <button type="button" onClick={() => setOpen(false)} aria-label="Close filters" className="text-muted-foreground hover:text-foreground">
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <div className="divide-y divide-border">
              <Row label="Followers">
                {FOLLOWER_BANDS.map((b) => (
                  <Chip key={b.label} on={value.minFollowers === b.min && value.maxFollowers === b.max} onClick={() => set({ minFollowers: b.min, maxFollowers: b.max })}>
                    {b.label}
                  </Chip>
                ))}
              </Row>
              <Row label="AI fit score">
                {SCORES.map((s) => (
                  <Chip key={s} on={value.minScore === s} onClick={() => set({ minScore: s })}>
                    {s ? `${s}+` : "Any"}
                  </Chip>
                ))}
              </Row>
              <Row label="Follows you">
                {(
                  [
                    ["any", "Any"],
                    ["yes", "Follows you"],
                    ["7", "New this week"],
                    ["30", "New this month"],
                  ] as const
                ).map(([v, l]) => (
                  <Chip key={v} on={(value.followed ?? "any") === v} onClick={() => set({ followed: v })}>
                    {l}
                  </Chip>
                ))}
              </Row>
              <Row label="Engaged by">
                {SIGNALS.map((s) => (
                  <Chip
                    key={s.value}
                    on={value.signals.includes(s.value)}
                    onClick={() =>
                      set({ signals: value.signals.includes(s.value) ? value.signals.filter((x) => x !== s.value) : [...value.signals, s.value] })
                    }
                  >
                    {s.label}
                  </Chip>
                ))}
                <Chip on={value.multiPost} onClick={() => set({ multiPost: !value.multiPost })}>
                  On 2+ posts
                </Chip>
              </Row>
              {posts && posts.length > 1 && (
                <Row label="Post">
                  <select
                    value={value.post}
                    onChange={(e) => set({ post: e.target.value })}
                    className="h-8 w-full rounded-md border border-border bg-card px-2 text-xs"
                    aria-label="Engaged with post"
                  >
                    <option value="">Any post</option>
                    {posts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </Row>
              )}
              <Row label="Contact">
                <Chip on={value.website} onClick={() => set({ website: !value.website })}>
                  Has website
                </Chip>
                {showEnrichment && (
                  <Chip on={value.email} onClick={() => set({ email: !value.email })}>
                    Has email
                  </Chip>
                )}
              </Row>
              {showEnrichment && (
                <Row label="Enrichment">
                  {(
                    [
                      ["any", "Any"],
                      ["enriched", "Enriched"],
                      ["passed", "Passed"],
                      ["not", "Not enriched"],
                    ] as const
                  ).map(([v, l]) => (
                    <Chip key={v} on={value.enrichment === v} onClick={() => set({ enrichment: v })}>
                      {l}
                    </Chip>
                  ))}
                </Row>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
