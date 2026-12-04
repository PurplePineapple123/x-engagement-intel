"use client";

import Link from "next/link";
import { Suspense, use, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, ExternalLink, Sparkles, X } from "lucide-react";
import type { Person } from "@/lib/data";
import { compact } from "@/lib/utils";
import { decodeEntities, domainOf, websiteFor } from "@/lib/web";
import type { AudienceItem } from "./audience-table";
import { Avatar } from "./avatar";
import { EnrichButton, EnrichmentDetails, EnrichmentResult, EnrichProgress, type EnrichConfig, type EnrichmentView } from "./enrich";
import { ContactRows, ReachBar } from "./reach";
import { PersonTrail } from "./person-trail";
import type { TweetAuthor } from "./tweet";
import { Kbd, OpenOnX, VerdictMenu, type Verdict } from "./verdict";
import { RichText } from "./x-post-card";

type TrailData = { person: Person; owner: TweetAuthor } | { error: string };

// One request per person per page visit, shared by the panel and the neighbour prefetch.
// Failed loads are dropped from the cache so Retry fetches again.
const trails = new Map<string, Promise<TrailData>>();
export function loadTrail(id: string): Promise<TrailData> {
  let p = trails.get(id);
  if (!p) {
    p = fetch(`/api/people/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as TrailData) : { error: res.status === 404 ? "No engagement found." : "Couldn't load their trail." }))
      .catch(() => ({ error: "Couldn't load their trail." }));
    p.then((d) => "error" in d && trails.delete(id));
    trails.set(id, p);
  }
  return p;
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const daysAgo = (iso: string) => {
  const d = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000));
  return d === 0 ? "today" : `${d}d ago`;
};

/**
 * Quick view of one lead in a panel on the right, for scanning a list fast: who they are, the AI's
 * call (correctable here), and every time they engaged with your posts. The list stays put behind it.
 */
export function LeadDrawer({
  r,
  verdict,
  position,
  total,
  enrich,
  enrichment,
  onCorrect,
  onStep,
  onClose,
  onOpenFull,
}: {
  r: AudienceItem;
  verdict: Verdict | null;
  /** 0-based index in the visible list, or -1 when the current filters hide this lead. */
  position: number;
  total: number;
  enrich?: EnrichConfig;
  enrichment: EnrichmentView | null;
  onCorrect: (v: Verdict) => void;
  onStep: (dir: 1 | -1) => void;
  onClose: () => void;
  onOpenFull: () => void;
}) {
  const fullHref = `/people/${encodeURIComponent(r.account_id)}`;
  const site = websiteFor(r);
  const host = site && domainOf(site);
  const [retry, setRetry] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  // A new lead starts at the top of the panel.
  useEffect(() => {
    body.current?.scrollTo(0, 0);
  }, [r.account_id]);

  const engagements = (r.trail_likes ?? 0) + (r.trail_replies ?? 0) + (r.trail_reposts ?? 0) + (r.trail_quotes ?? 0);
  const stats = [
    r.followed_at ? (r.follow_baseline ? `follows you since before ${shortDate(r.followed_at)}` : `followed you ${shortDate(r.followed_at)}`) : null,
    r.trail_posts ? `${r.trail_posts} post${r.trail_posts === 1 ? "" : "s"}` : null,
    engagements ? `${engagements} engagement${engagements === 1 ? "" : "s"}` : null,
    r.first_seen ? `first ${shortDate(r.first_seen)}` : null,
    r.last_seen ? `last ${daysAgo(r.last_seen)}` : null,
  ].filter(Boolean);

  return (
    <aside
      data-lead-drawer
      // Any in-app link here (full profile, one of your posts) leaves the list: remember the spot first.
      onClickCapture={(e) => {
        if ((e.target as Element).closest('a[href^="/"]')) onOpenFull();
      }}
      aria-label={`Quick view: ${r.name ?? r.username}`}
      className="fixed inset-y-0 right-0 z-40 flex w-full flex-col border-l border-border bg-card shadow-[-8px_0_24px_-12px_rgb(0_0_0/0.18)] sm:w-[540px]"
    >
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border px-2">
        <button type="button" onClick={() => onStep(-1)} disabled={position === 0} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30" title="Previous lead (K or ↑)">
          <ChevronUp className="size-4" />
        </button>
        <button type="button" onClick={() => onStep(1)} disabled={position >= total - 1 && position !== -1} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30" title="Next lead (J or ↓)">
          <ChevronDown className="size-4" />
        </button>
        <span className="ml-1 text-xs text-muted-foreground tabular-nums">{position >= 0 ? `${position + 1} of ${total}` : "Hidden by your filters"}</span>
        <Link href={fullHref} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-foreground/80 hover:bg-muted hover:text-foreground">
          Open full profile <ExternalLink className="size-3" />
        </Link>
        <button type="button" onClick={onClose} className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground" title="Close (Esc)">
          <X className="size-4" />
        </button>
      </div>

      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <section className="px-5 pt-4 pb-4">
          <div className="flex gap-3">
            <Link href={fullHref} className="shrink-0 self-start rounded-full hover:opacity-90" title="Open full profile">
              <Avatar src={r.avatar_url} name={r.username} size={48} />
            </Link>
            <div className="min-w-0 flex-1">
              <Link href={fullHref} className="block truncate text-base leading-6 font-semibold hover:underline">
                {r.name ?? `@${r.username}`}
              </Link>
              <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted-foreground">
                <a href={`https://x.com/${r.username}`} target="_blank" rel="noreferrer" className="hover:text-sky-600 hover:underline" title="Open their X profile">
                  @{r.username}
                </a>
                {r.followers != null && <span className="text-xs">· {compact(r.followers)} followers</span>}
                {host && (
                  <a href={site} target="_blank" rel="noreferrer nofollow" className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline" title={site}>
                    · {host} <ExternalLink className="size-3" />
                  </a>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-0.5 self-start">
              {r.ai_verdict && <VerdictMenu value={verdict} ai={r.ai_verdict as Verdict} score={r.ai_score} corrected={Boolean(r.user_verdict)} onChange={onCorrect} className="mr-1" />}
              {enrich && r.source === "live" && !r.protected && (
                <EnrichButton ids={[r.account_id]} config={enrich} label={enrichment?.status === "error" ? "Retry enrich" : enrichment ? "Re-enrich" : "Enrich"} size="icon" />
              )}
              {r.source === "live" && <OpenOnX username={r.username} hint="O" />}
            </div>
          </div>
          {(r.ai_role || r.ai_company) && <div className="mt-2 text-sm font-medium text-foreground/85">{[r.ai_role, r.ai_company].filter(Boolean).join(" at ")}</div>}
          <p className="mt-1.5 text-[13.5px] leading-relaxed break-words whitespace-pre-line text-foreground/75">
            {r.bio ? <RichText text={decodeEntities(r.bio)} /> : <span className="text-muted-foreground">{r.protected ? "Protected account." : "No bio."}</span>}
          </p>

          {r.ai_reason && (
            <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-violet-950/75" title="Why the AI scored them this way">
              <Sparkles className="mt-0.5 size-3 shrink-0 text-violet-500" />
              <span>{r.ai_reason}</span>
            </p>
          )}
          <EnrichProgress id={r.account_id} />
          <ContactRows r={r} e={enrichment?.status === "error" ? null : enrichment} config={enrich} />
          {enrichment?.status === "error" && <EnrichmentResult id={r.account_id} e={enrichment} config={enrich} />}
          {enrichment && enrichment.status !== "error" && (
            <div className="mt-2">
              <EnrichmentDetails e={enrichment} />
            </div>
          )}
        </section>

        <section className="border-t border-border bg-muted/20 px-5 pt-3 pb-5">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="text-sm font-medium">Engagement with your posts</h3>
            {stats.length > 0 && <span className="text-xs text-muted-foreground">{stats.join(" · ")}</span>}
          </div>
          <Suspense key={`${r.account_id}:${retry}`} fallback={<TrailSkeleton />}>
            <Trail id={r.account_id} onRetry={() => setRetry((n) => n + 1)} />
          </Suspense>
        </section>
      </div>

      <ReachBar r={r} e={enrichment} />

      <div className="hidden shrink-0 border-t border-border px-4 py-1.5 text-[11px] text-muted-foreground sm:block">
        <Kbd>J</Kbd> <Kbd>K</Kbd> next and previous · <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> verdict · <Kbd>E</Kbd> enrich · <Kbd>O</Kbd> open on X · <Kbd>Esc</Kbd> close
      </div>
    </aside>
  );
}

function Trail({ id, onRetry }: { id: string; onRetry: () => void }) {
  const data = use(loadTrail(id));
  if ("error" in data)
    return (
      <p className="text-xs text-muted-foreground">
        {data.error}{" "}
        <button type="button" onClick={onRetry} className="underline hover:text-foreground">
          Retry
        </button>
      </p>
    );
  const p = data.person;
  if (!p.events.length) return <p className="text-xs text-muted-foreground">No engagement on the posts you’ve scanned yet. They’re here because they follow you.</p>;
  return (
    <PersonTrail
      person={{ name: p.name, username: p.username, avatarUrl: p.avatar_url, href: `/people/${encodeURIComponent(p.account_id)}` }}
      owner={data.owner}
      events={p.events}
      dense
    />
  );
}

function TrailSkeleton() {
  return (
    <div className="space-y-3 rounded-xl border border-border bg-card p-3" aria-busy>
      {[0, 1].map((i) => (
        <div key={i} className="flex gap-3">
          <div className="size-10 shrink-0 animate-pulse rounded-full bg-muted" />
          <div className="flex-1 space-y-2 pt-1">
            <div className="h-3 w-1/3 animate-pulse rounded bg-muted" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
            <div className="h-14 animate-pulse rounded-xl bg-muted/70" />
          </div>
        </div>
      ))}
    </div>
  );
}
