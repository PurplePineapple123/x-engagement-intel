import { demoAiOn } from "@/lib/demo-ai";
import Link from "next/link";
import { compact } from "@/lib/utils";
import { notFound } from "next/navigation";
import { ArrowLeft, BarChart2, ChevronRight, ExternalLink, Heart, Info, MessageCircle, Quote, Repeat2 } from "lucide-react";
import { LeadList } from "@/components/lead-list";
import { AnalyzeButton } from "@/components/analyze-button";
import { ScoreMenu } from "@/components/score-button";
import { estimateScoringCost, scoreSummary } from "@/lib/scoring";
import { scoringBrandCount } from "@/lib/brands";
import { activeBusiness, audience, competitorLikesReadable, freshConfig, getPost, previewEngagementImport, removedSummary } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";
import { parseMedia } from "@/components/post-media";
import { MediaGrid, RichText } from "@/components/x-post-card";
import { Avatar } from "@/components/avatar";
import { tweetText } from "@/lib/web";
import { currentUser } from "@/lib/session";
import { MonitorToggle } from "@/components/monitor-toggle";
import { monitorDailyEstimate, monitorStopsAt } from "@/lib/monitor";
import { scanState } from "@/lib/scans";
import { ScanEmpty, ScanProgress } from "@/components/scan-progress";

export default async function PostAudiencePage(props: PageProps<"/posts/[id]">) {
  const { id } = await props.params;
  const postId = decodeURIComponent(id);
  const biz = await activeBusiness();
  const brands = await scoringBrandCount();
  const post = await getPost(postId, biz.id);
  if (!post) notFound();
  const rows = await audience({ businessId: biz.id, postId, mode: post.source });
  const coverage = post.coverage ? (JSON.parse(post.coverage) as Record<string, { accessible: number; note: string }>) : null;
  const aiOn = gates.autoQualification() || demoAiOn();
  const summary = await scoreSummary(post.id, biz.id);
  const scoredAny = summary.qualified + summary.maybe + summary.not > 0;
  const isCompetitor = Boolean(post.competitor_id);
  const estimate = previewEngagementImport(post, isCompetitor ? await competitorLikesReadable(post.source) : null);
  const expectedPeople = estimate.lines.reduce((n, l) => n + l.userReads, 0);
  const analysed = Boolean(post.engagement_fetched_at);
  const me = await currentUser();
  const scan = me ? await scanState(me.id, post.id) : undefined;
  const scanning = Boolean(scan?.running);
  const media = parseMedia(post.media);
  const author = isCompetitor
    ? { name: post.comp_name, username: post.comp_username ?? "competitor", avatarUrl: post.comp_avatar }
    : { name: me?.name ?? null, username: me?.username ?? "you", avatarUrl: me?.avatar_url ?? null };

  const signals = [
    { key: "reply", label: "Replies", icon: MessageCircle, total: post.replies },
    { key: "repost", label: "Reposts", icon: Repeat2, total: post.reposts },
    { key: "like", label: "Likes", icon: Heart, total: post.likes },
    { key: "quote", label: "Quotes", icon: Quote, total: post.quotes },
  ];
  const coverageNote = coverage
    ? Object.values(coverage)
        .map((c) => c.note)
        .filter((n) => /at most|older than/.test(n))
        .join(" ")
    : "";

  const remaining = (await budget()).remaining;
  const blockedReason = post.source === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const stopsAt = monitorStopsAt(post.created_at);
  const tooOld = isPast(stopsAt);

  return (
    <div className="pb-6">
      {/* Record header: breadcrumb and actions, the post as X shows it, then one row of numbers. Full width, flush with the table below. */}
      <section className="relative border-b border-border bg-card">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-5 pt-3 md:px-6">
          <nav className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
            <Link href={isCompetitor ? `/competitors?c=${post.competitor_id}` : "/"} className="inline-flex items-center gap-1 hover:text-foreground">
              <ArrowLeft className="size-3.5" /> {isCompetitor ? "Competitors" : "Your posts"}
            </Link>
            {isCompetitor && post.comp_username && (
              <>
                <ChevronRight className="size-3.5 text-muted-foreground/60" />
                <span className="truncate">@{post.comp_username}</span>
              </>
            )}
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="truncate text-foreground">Post from {shortDate(post.created_at)}</span>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {post.source === "live" && (
              <MonitorToggle
                postId={post.id}
                on={Boolean(post.monitor)}
                nextAt={post.monitor_next_at}
                lastNote={post.monitor_note}
                stopsAt={stopsAt.toISOString()}
                perDay={monitorDailyEstimate(post)}
                remaining={remaining}
                disabledReason={tooOld ? "Over 7 days old: X no longer returns its replies." : blockedReason}
              />
            )}
            {analysed && aiOn && !scanning && (
              <ScoreMenu
                postId={post.id}
                unscored={summary.unscored + summary.returning}
                returning={summary.returning}
                estimate={estimateScoringCost(summary.unscored + summary.returning) * brands}
                scoredAny={scoredAny}
              />
            )}
            <AnalyzeButton
              postId={post.id}
              analysed={analysed}
              mode={post.source}
              estimate={estimate}
              aiEstimate={aiOn ? estimateScoringCost(expectedPeople) * brands : null}
              remaining={remaining}
              blockedReason={blockedReason}
              hideReview
              prominent
              scan={scan}
              autoOpen={!analysed && (await props.searchParams).scan === "1"}
            />
          </div>
        </div>

        <article className="flex gap-3 px-5 pt-3 pb-3 md:px-6">
          <Avatar src={author.avatarUrl} name={author.username} size={40} />
          <div className="min-w-0 max-w-[720px] flex-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-[14px] leading-tight">
              <span className="font-semibold">{author.name ?? author.username}</span>
              <span className="truncate text-muted-foreground">@{author.username}</span>
              <span className="text-muted-foreground">·</span>
              <span className="shrink-0 text-muted-foreground">{shortDate(post.created_at, true)}</span>
              {post.source === "live" && (
                <a href={post.url} target="_blank" rel="noreferrer" className="ml-1 inline-flex shrink-0 items-center gap-0.5 text-muted-foreground hover:text-foreground">
                  Open on X <ExternalLink className="size-3" />
                </a>
              )}
            </div>
            <p className="mt-1 text-[15px] leading-normal break-words whitespace-pre-line">
              <RichText text={tweetText(post.text)} />
            </p>
            {media.length > 0 && (
              <div className="max-w-[480px] [&_a]:mt-2 [&_div]:max-h-[180px]! [&_img]:max-h-[180px]!">
                <MediaGrid media={media} href={post.url} compact />
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] text-muted-foreground">
              {signals.map((s) => (
                <span
                  key={s.key}
                  className="inline-flex items-center gap-1.5 tabular-nums"
                  title={coverage?.[s.key] ? `${s.label}: ${coverage[s.key].accessible} of ${s.total} readable. ${coverage[s.key].note}` : s.label}
                >
                  <s.icon className="size-4" /> {compact(s.total)}
                </span>
              ))}
              {post.impressions != null && (
                <span className="inline-flex items-center gap-1.5 tabular-nums" title="Views">
                  <BarChart2 className="size-4" /> {compact(post.impressions)}
                </span>
              )}
            </div>
          </div>
        </article>

        {isCompetitor && (
          <div className="border-t border-border px-5 py-1.5 text-xs text-muted-foreground md:px-6">
            Competitor post{post.comp_company ? ` · ${post.comp_company}` : ""}. People found here are marked &ldquo;via @{post.comp_username}&rdquo; in Leads.
            {analysed && coverage?.like && post.likes > 0 && ` X returned ${coverage.like.accessible} of ${compact(post.likes)} likers.`}
          </div>
        )}

        {/* The post's numbers: what the scan found, in one row. */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t md:gap-x-7 border-border px-5 py-2.5 md:px-6">
          {analysed && !scanning ? (
            <>
              <Stat label="People" value={rows.length} />
              <Stat label="Qualified" value={summary.qualified} dot="bg-emerald-500" />
              <Stat label="Maybe" value={summary.maybe} dot="bg-amber-400" />
              <Stat label="Not a fit" value={summary.not} dot="bg-zinc-300" />
              {summary.removed > 0 && (
                <Link href="/audience/removed" className="group" title="Hidden here and skipped on rescans">
                  <Stat label="Archived" value={summary.removed} hover />
                </Link>
              )}
              <span className="ml-auto inline-flex items-center gap-1.5 text-[13px] text-muted-foreground">
                Checked {ago(post.engagement_fetched_at!)}
                <span className="text-muted-foreground/60">·</span>
                <span title={coverageNote || undefined}>
                  ${post.cost.toFixed(2)} {post.source === "live" ? "spent" : "simulated"}
                </span>
                {coverageNote && (
                  <span className="inline-flex cursor-help" title={coverageNote}>
                    <Info className="size-3.5" />
                  </span>
                )}
              </span>
            </>
          ) : scanning ? (
            <span className="text-[13px] text-muted-foreground">Scanning. Leads fill in below as they&apos;re found.</span>
          ) : (
            <span className="text-[13px] text-muted-foreground">Not scanned yet. You&apos;ll see the cost before anything runs.</span>
          )}
        </div>
        <ScanProgress postId={post.id} initial={scan} scoring={aiOn} />
      </section>

      {analysed || rows.length > 0 ? (
        <div>
          <LeadList
            intro={
              !scoredAny &&
              !scanning && (
                <p className="mb-3 rounded-lg bg-muted px-3 py-2 text-[13px] text-muted-foreground">
                  {aiOn ? "Nobody on this post has been scored yet. Use the button above to score them." : "AI scoring is off. Set AI_SCORING=on and ANTHROPIC_API_KEY to sort people automatically."}
                </p>
              )
            }
            items={rows}
            fresh={await freshConfig()}
            removedCount={(await removedSummary(post.source)).removed}
            enrich={post.source === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), emailLookup: emailLookupOn(), emailCost: hunterUsd(), linkedinLookup: linkedinLookupOn(), linkedinCost: pdlUsd(), remaining } : undefined}
          />
        </div>
      ) : (
        <div className="mx-auto max-w-[1000px] px-6 pt-6">
          <ScanEmpty postId={post.id} initial={scan} />
        </div>
      )}
    </div>
  );
}

function ago(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const h = Math.round(mins / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** One number in the header row: a big figure over a small label. No boxes. */
function Stat({ label, value, dot, hover }: { label: string; value: number; dot?: string; hover?: boolean }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className={`text-[17px] font-semibold tabular-nums ${hover ? "group-hover:underline" : ""}`}>{value}</span>
      <span className="inline-flex items-center gap-1 text-[13px] text-muted-foreground">
        {dot && <span className={`size-1.5 rounded-full ${dot}`} />}
        {label}
      </span>
    </span>
  );
}

function shortDate(iso: string, withTime = false) {
  const d = new Date(iso);
  const day = d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
  return withTime ? `${day}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : day;
}

function isPast(d: Date) {
  return d.getTime() < Date.now();
}
