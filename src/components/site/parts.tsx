"use client";

import { Check, ChevronDown, Copy, Crosshair, ExternalLink, FileText, Heart, Loader2, Mail, MessageCircle, MousePointer2, Quote, Repeat2, Search, Settings, Sparkles, UserCheck, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { XLogo } from "@/components/brand";
import { VERDICT_STYLE, type Verdict } from "@/components/verdict";
import { cn } from "@/lib/utils";
import { BrandMark } from "./brand";
import { POST, type SampleLead, type Signal } from "./data";

/**
 * Presentational copies of the dashboard's own pieces (rail, top bar, lead rows, verdict pill,
 * quick view), with the same classes, for the public site. No data access, no menus.
 */

export const SIGNALS: Record<Signal, { icon: typeof Heart; label: string }> = {
  reply: { icon: MessageCircle, label: "Replied" },
  quote: { icon: Quote, label: "Quoted" },
  repost: { icon: Repeat2, label: "Reposted" },
  like: { icon: Heart, label: "Liked" },
  follow: { icon: UserPlus, label: "Followed you" },
};

export function VerdictPill({ v, score, className }: { v: Verdict; score?: number; className?: string }) {
  const s = VERDICT_STYLE[v];
  return (
    <span className={cn("inline-flex h-7 items-center gap-1.5 rounded-md pr-1.5 pl-2 text-xs font-medium whitespace-nowrap ring-1 ring-inset", s.pill, className)}>
      <span className={cn("size-1.5 rounded-full", s.dot)} />
      {s.label}
      {score != null && <span className="tabular-nums opacity-60">{score}</span>}
      <ChevronDown className="size-3 opacity-50" />
    </span>
  );
}

export function SignalIcons({ signals }: { signals: Signal[] }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {signals.map((t) => {
        const S = SIGNALS[t];
        return (
          <span key={t} title={S.label} className="inline-flex size-4 items-center justify-center text-foreground/55">
            <S.icon className="size-3.5" strokeWidth={2.25} />
          </span>
        );
      })}
    </span>
  );
}

export const ROW_GRID = "grid-cols-[36px_minmax(0,1fr)] lg:grid-cols-[36px_minmax(180px,1.05fr)_minmax(0,1.4fr)_150px_minmax(150px,0.8fr)]";

export function TableHead() {
  return (
    <div className={cn("hidden items-center border-b border-border bg-[#fafbfc] text-[11px] font-medium tracking-wide text-muted-foreground uppercase lg:grid", ROW_GRID)}>
      <div className="grid place-items-center py-2">
        <Box />
      </div>
      <div className="border-l border-border/60 px-3 py-2">Person</div>
      <div className="border-l border-border/60 px-3 py-2">What they did</div>
      <div className="border-l border-border/60 px-3 py-2">Fit</div>
      <div className="border-l border-border/60 px-3 py-2">Contact</div>
    </div>
  );
}

function Box({ on }: { on?: boolean }) {
  return (
    <span className={cn("grid size-3.5 place-items-center rounded-[3px] border", on ? "border-foreground bg-foreground text-white" : "border-zinc-400 bg-white")}>
      {on && <Check className="size-2.5" strokeWidth={3.5} />}
    </span>
  );
}

/** One lead row, laid out like lead-list.tsx: person, what they did, fit, contact. */
export function LeadRow({ r, active, hidePill, className, style }: { r: SampleLead; active?: boolean; hidePill?: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <div
      style={style}
      className={cn(
        "relative grid items-start border-b border-border/70 text-[13px] transition-colors last:border-b-0 lg:items-center",
        ROW_GRID,
        active ? "bg-[var(--brand-soft)] shadow-[inset_2px_0_0_var(--brand)]" : "bg-card",
        className,
      )}
    >
      <div className="grid place-items-center self-stretch py-3">
        <Box />
      </div>
      <div className="flex min-w-0 items-center gap-2.5 py-2.5 pr-3 lg:self-stretch lg:border-l lg:border-border/50 lg:pl-3">
        <span className="relative shrink-0">
          <Avatar src={r.photo ?? null} name={r.username} size={32} />
          {r.isNew && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[var(--brand)] ring-2 ring-white" title="New" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium underline decoration-border underline-offset-[3px]">{r.name}</div>
          <div className="truncate text-xs text-muted-foreground">
            @{r.username} · {r.followers} · {r.role}
          </div>
        </div>
        <div className="lg:hidden">{!hidePill && <VerdictPill v={r.verdict} score={r.score} />}</div>
      </div>
      <div className="col-start-2 min-w-0 pr-3 pb-2.5 lg:col-start-auto lg:self-stretch lg:border-l lg:border-border/50 lg:py-2.5 lg:pl-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          <SignalIcons signals={r.signals} />
          {r.posts && r.posts > 1 && <span className="inline-flex h-[18px] items-center rounded bg-muted px-1.5 text-[11px] font-medium text-foreground/65">{r.posts} posts</span>}
          {r.via && <span className="truncate text-violet-700">via @{r.via}</span>}
        </div>
        {r.wrote ? (
          <p className="mt-1 line-clamp-2 border-l-2 border-border pl-2 text-[13px] leading-snug text-foreground/85">{r.wrote}</p>
        ) : (
          <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{r.reason}</p>
        )}
      </div>
      <div className="hidden lg:block lg:self-stretch lg:border-l lg:border-border/50 lg:px-3 lg:py-2.5">
        <span className={cn("inline-block transition-all duration-300", hidePill ? "scale-90 opacity-0" : "opacity-100")}>
          <VerdictPill v={r.verdict} score={r.score} />
        </span>
      </div>
      <div className="col-start-2 hidden min-w-0 pr-3 pb-2.5 lg:col-start-auto lg:block lg:self-stretch lg:border-l lg:border-border/50 lg:py-2.5 lg:pl-3">
        <Contact r={r} />
      </div>
    </div>
  );
}

export function Contact({ r }: { r: SampleLead }) {
  if (r.email)
    return (
      <span className="inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-border px-2.5 text-xs font-medium">
        <Mail className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate">{r.email}</span>
      </span>
    );
  if (r.site)
    return (
      <span className="inline-flex items-center gap-1 text-[13px] text-[var(--brand)]">
        {r.site} <ExternalLink className="size-3" />
      </span>
    );
  return <span className="text-xs text-muted-foreground">No website</span>;
}

/** The dashboard's thin icon rail. */
export function Rail({ badge }: { badge?: string }) {
  const items = [Users, FileText, Crosshair, UserCheck];
  return (
    <aside className="hidden w-14 shrink-0 flex-col items-center gap-1 border-r border-border bg-[#fafbfc] py-3 md:flex">
      <BrandMark size={32} className="mb-3" />
      {items.map((Icon, i) => (
        <span key={i} className={cn("relative grid size-9 place-items-center rounded-lg text-muted-foreground", i === 1 && "bg-[var(--brand-soft)] text-[var(--brand)] ring-1 ring-[var(--brand-line)]")}>
          <Icon className="size-[18px]" />
          {i === 0 && badge && <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-[var(--brand)] px-1 text-center text-[9.5px] leading-4 font-semibold text-white tabular-nums">{badge}</span>}
        </span>
      ))}
      <div className="flex-1" />
      <span className="grid size-9 place-items-center rounded-lg text-muted-foreground">
        <Settings className="size-[18px]" />
      </span>
    </aside>
  );
}

/** The dashboard's top bar: search, sample-data chip, budget, Check a post. */
export function TopBar({ spent = "0.31" }: { spent?: string }) {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-white px-3 md:px-4">
      <div className="flex h-8 w-full max-w-[280px] items-center gap-2 rounded-lg border border-border px-2.5 text-[13px] text-muted-foreground">
        <Search className="size-4" />
        <span className="truncate">Search leads</span>
        <span className="ml-auto hidden text-[11px] sm:inline">⌘K</span>
      </div>
      <div className="ml-auto flex items-center gap-2">
        <span className="hidden h-8 items-center rounded-lg border border-border px-2.5 text-xs text-muted-foreground xl:inline-flex">Sample data</span>
        <span className="hidden h-8 items-center gap-2 rounded-lg border border-border px-2.5 text-xs sm:inline-flex">
          <span>
            <b className="font-semibold">${spent}</b> <span className="text-muted-foreground">of $10</span>
          </span>
          <span className="h-1 w-10 overflow-hidden rounded-full bg-muted">
            <span className="block h-full w-[4%] rounded-full bg-foreground/70" />
          </span>
        </span>
        <span className="inline-flex h-8 items-center gap-2 rounded-lg bg-primary px-3 text-[13px] font-medium text-primary-foreground">
          <XLogo className="size-3.5" />
          <span className="hidden sm:inline">Check a post</span>
        </span>
      </div>
    </header>
  );
}

/** Your post, rendered like X, with live-ticking engagement counts. */
export function PostCard({ counts, footer }: { counts: { replies: number; reposts: number; likes: number; follows: number }; footer?: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div className="flex gap-3 px-4 pt-3.5 pb-3 sm:px-5">
        <Avatar src={POST.photo} name={POST.username} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 text-[14px] leading-5">
            <span className="font-semibold">{POST.name}</span>
            <span className="truncate text-muted-foreground">
              @{POST.username} · {POST.time}
            </span>
            <XLogo className="ml-auto size-3.5 shrink-0 text-foreground/70" />
          </div>
          <p className="mt-0.5 text-[14px] leading-[1.45] whitespace-pre-line text-foreground/90">{POST.text}</p>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground tabular-nums">
            <Count icon={MessageCircle} n={counts.replies} label="replies" />
            <Count icon={Repeat2} n={counts.reposts} label="reposts" />
            <Count icon={Heart} n={counts.likes} label="likes" />
            <Count icon={UserPlus} n={counts.follows} label="new followers" />
          </div>
        </div>
      </div>
      {footer}
    </div>
  );
}

function Count({ icon: Icon, n, label }: { icon: typeof Heart; n: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Icon className="size-3.5" strokeWidth={2.25} />
      <b className="font-semibold text-foreground">{n}</b>
      <span className="hidden sm:inline">{label}</span>
    </span>
  );
}

/** The quick-view side panel for one lead, as in lead-drawer.tsx. */
/** Where the quick view's email lookup is: not run, cursor on the button, clicked, searching, found. */
export type EnrichStage = "idle" | "hover" | "press" | "finding" | "found";

export function QuickView({ r, enrich = "found", className }: { r: SampleLead; enrich?: EnrichStage; className?: string }) {
  return (
    <div className={cn("flex flex-col bg-card", className)}>
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-3 text-xs text-muted-foreground">
        <ChevronDown className="size-4 rotate-180" />
        <ChevronDown className="size-4" />
        <span className="ml-1 tabular-nums">1 of 46</span>
        <span className="ml-auto text-base leading-none">×</span>
      </div>
      <section className="px-5 pt-4 pb-4">
        <div className="flex gap-3">
          <Avatar src={r.photo ?? null} name={r.username} size={44} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] leading-6 font-semibold">{r.name}</div>
            <div className="truncate text-[13px] text-muted-foreground">
              @{r.username} · <span className="text-xs">{r.followers} followers</span>
            </div>
          </div>
          <VerdictPill v={r.verdict} score={r.score} className="self-start" />
        </div>
        <div className="mt-2 text-sm font-medium text-foreground/85">{r.role.replace(" · ", " at ")}</div>
        <p className="mt-1.5 flex items-start gap-1.5 rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-violet-950/75">
          <Sparkles className="mt-0.5 size-3 shrink-0 text-violet-500" />
          <span>{r.reason}</span>
        </p>
        <dl className="mt-3.5 grid grid-cols-[72px_1fr] items-center gap-x-3 gap-y-2 text-[13px]">
          <dt className="text-xs text-muted-foreground">Works at</dt>
          <dd className="truncate">
            <span className="font-medium">{r.role.split(" · ")[1]}</span>
            {r.site && <span className="text-muted-foreground"> · {r.site}</span>}
          </dd>
          <dt className="text-xs text-muted-foreground">Email</dt>
          <dd className="relative flex min-h-7 min-w-0 items-center">
            {enrich === "found" ? (
              <span className="inline-flex h-7 max-w-full animate-[site-pop_0.45s_cubic-bezier(0.34,1.56,0.64,1)] items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-900">
                <Mail className="size-3 shrink-0" />
                <span className="truncate">{r.email}</span>
                <Copy className="size-3 shrink-0 opacity-50" />
              </span>
            ) : (
              <span
                className={cn(
                  "relative inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-all duration-150",
                  enrich === "press" ? "scale-95 border-[var(--brand)] bg-[var(--brand-soft)]" : enrich === "hover" ? "border-foreground/25 bg-muted" : "border-border bg-card",
                )}
              >
                {enrich === "finding" ? <Loader2 className="size-3 animate-spin text-[var(--brand)]" /> : <Mail className="size-3 text-muted-foreground" />}
                {enrich === "finding" ? "Finding email…" : "Find email"}
                {enrich !== "finding" && <span className="font-normal text-muted-foreground tabular-nums">$0.05</span>}
                {/* The pointer that clicks it. */}
                <MousePointer2
                  className={cn(
                    "pointer-events-none absolute top-[60%] left-[70%] size-5 fill-foreground stroke-white transition-all duration-500 ease-out",
                    enrich === "hover" || enrich === "press" ? "translate-x-0 translate-y-0 opacity-100" : "translate-x-10 translate-y-8 opacity-0",
                    enrich === "press" && "scale-90",
                  )}
                  strokeWidth={1.5}
                />
              </span>
            )}
          </dd>
          <dt className="text-xs text-muted-foreground">LinkedIn</dt>
          <dd className="flex min-h-7 items-center">
            {enrich === "found" ? (
              <span className="inline-flex h-7 animate-[site-pop_0.45s_cubic-bezier(0.34,1.56,0.64,1)_0.15s_both] items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium">
                <span className="grid size-3.5 place-items-center rounded-[3px] bg-[#0A66C2] text-[8px] font-bold text-white">in</span>
                /in/{r.username}
              </span>
            ) : enrich === "finding" ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> Checking their profile…
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">Not looked up</span>
            )}
          </dd>
        </dl>
      </section>
      <section className="flex-1 border-t border-border bg-muted/20 px-5 pt-3 pb-4">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 className="text-[13px] font-medium">Engagement with your posts</h3>
          <span className="text-xs text-muted-foreground">{r.posts ?? 1} posts</span>
        </div>
        {r.wrote && (
          <div className="rounded-lg border border-border bg-card p-3">
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MessageCircle className="size-3.5" /> Replied to your post · 2h
            </div>
            <p className="mt-1.5 text-[13px] leading-snug">{r.wrote}</p>
          </div>
        )}
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Heart className="size-3" /> Liked 3 posts
          </span>
          <span className="inline-flex items-center gap-1">
            <UserPlus className="size-3" /> Followed you today
          </span>
        </div>
      </section>
      <div className="shrink-0 border-t border-border px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 items-center gap-2 rounded-full bg-foreground px-3.5 text-[13px] font-medium text-background">
            <XLogo className="size-3" /> Reply on X
          </span>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium">
            <MessageCircle className="size-3.5" /> DM
          </span>
          <span className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium transition-opacity duration-300", enrich !== "found" && "opacity-35")}>
            <Mail className="size-3.5" /> Email
          </span>
        </div>
      </div>
    </div>
  );
}

/** A window frame around a product view: hairline border, soft shadow, nothing else. */
export function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04),0_24px_48px_-24px_rgb(0_0_0/0.25)]", className)}>{children}</div>;
}


