import { demoAiOn } from "@/lib/demo-ai";
import Link from "next/link";
import { compact } from "@/lib/utils";
import { notFound } from "next/navigation";
import { ArrowLeft, Heart, Info, MessageCircle, Quote, Repeat2 } from "lucide-react";
import { LeadList } from "@/components/lead-list";
import { AnalyzeButton } from "@/components/analyze-button";
import { ScoreMenu } from "@/components/score-button";
import { estimateScoringCost, scoreSummary } from "@/lib/scoring";
import { activeBusiness, audience, competitorLikesReadable, freshConfig, getPost, previewEngagementImport, removedSummary } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";
import { parseMedia } from "@/components/post-media";
import { XPostCard } from "@/components/x-post-card";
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
      <div className="mx-auto max-w-[1000px] px-6 pt-6">
      <Link
        href={isCompetitor ? `/competitors?c=${post.competitor_id}` : "/"}
        className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {isCompetitor ? "Competitors" : "Posts"}
      </Link>

      {/* The post as X shows it, with one summary line and the post's actions as its footer. */}
      {/* No overflow-hidden: the Find leads cost popover drops below the card. */}
      <section className="relative rounded-2xl border border-border bg-card">
        <div className="px-5 pt-4 pb-3.5 [&_img]:max-h-[220px]!">
          <XPostCard
            compact
            author={
              isCompetitor
                ? { name: post.comp_name, username: post.comp_username ?? "competitor", avatarUrl: post.comp_avatar }
                : { name: me?.name ?? null, username: me?.username ?? "you", avatarUrl: me?.avatar_url ?? null }
            }
            text={tweetText(post.text)}
            media={media}
            createdAt={post.created_at}
            url={post.url}
            live={post.source === "live"}
            views={post.impressions}
            stats={signals.map((s) => ({
              key: s.key,
              total: s.total,
              title: coverage?.[s.key] ? `${s.label}: ${coverage[s.key].accessible} of ${s.total} readable. ${coverage[s.key].note}` : s.label,
            }))}
          />
        </div>
        {isCompetitor && (
          <div className="border-t border-border bg-violet-500/5 px-5 py-1.5 text-xs text-violet-800">
            Competitor post{post.comp_company ? ` · ${post.comp_company}` : ""}. People found here are marked &ldquo;via @{post.comp_username}&rdquo; in All leads.
            {analysed && coverage?.like && post.likes > 0 && ` X returned ${coverage.like.accessible} of ${compact(post.likes)} likers.`}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border px-5 py-4">
          {analysed && !scanning ? (
            <div className="flex min-w-0 items-center gap-3 text-[13px] whitespace-nowrap">
              <VerdictBar qualified={summary.qualified} maybe={summary.maybe} not={summary.not} />
              <span className="tabular-nums">
                <b className="font-semibold text-emerald-700">{summary.qualified}</b> <span className="text-muted-foreground">qualified</span>
                <span className="mx-1.5 text-muted-foreground/60">·</span>
                <b className="font-semibold text-amber-700">{summary.maybe}</b> <span className="text-muted-foreground">maybe</span>
                <span className="mx-1.5 text-muted-foreground/60">·</span>
                <span className="text-muted-foreground">
                  {rows.length} people
                  {summary.removed > 0 && (
                    <Link href="/audience/removed" className="hover:text-foreground hover:underline" title="Hidden here and skipped on rescans">
                      {" "}
                      · {summary.removed} removed
                    </Link>
                  )}{" "}
                  · {ago(post.engagement_fetched_at!)}
                </span>
              </span>
              <span
                className="inline-flex cursor-help text-muted-foreground"
                title={[`$${post.cost.toFixed(2)} ${post.source === "live" ? "spent" : "simulated"} on this post.`, `${summary.not} not a fit.`, coverageNote].filter(Boolean).join(" ")}
              >
                <Info className="size-3.5" />
              </span>
            </div>
          ) : scanning ? (
            <span className="text-[13px] text-muted-foreground">Progress below. Leads fill in as they&apos;re found.</span>
          ) : (
            <span className="text-[13px] text-muted-foreground">Not scanned yet. You&apos;ll see the cost before anything runs.</span>
          )}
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
                estimate={estimateScoringCost(summary.unscored + summary.returning)}
                scoredAny={scoredAny}
              />
            )}
            <AnalyzeButton
              postId={post.id}
              analysed={analysed}
              mode={post.source}
              estimate={estimate}
              aiEstimate={aiOn ? estimateScoringCost(expectedPeople) : null}
              remaining={remaining}
              blockedReason={blockedReason}
              hideReview
              prominent
              scan={scan}
              autoOpen={!analysed && (await props.searchParams).scan === "1"}
            />
          </div>
        </div>
        <ScanProgress postId={post.id} initial={scan} scoring={aiOn} />
      </section>
      </div>

      {analysed || rows.length > 0 ? (
        <div className="mt-5 border-t border-border">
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
        <div className="mx-auto max-w-[1000px] px-6">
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

/** A slim stacked bar of verdicts: green qualified, amber maybe, grey not a fit. */
function VerdictBar({ qualified, maybe, not }: { qualified: number; maybe: number; not: number }) {
  const total = qualified + maybe + not;
  if (!total) return null;
  const seg = (n: number, cls: string) => (n ? <span className={cls} style={{ width: `${(n / total) * 100}%` }} /> : null);
  return (
    <span className="flex h-1.5 w-24 overflow-hidden rounded-full bg-zinc-200" aria-hidden>
      {seg(qualified, "bg-emerald-500")}
      {seg(maybe, "bg-amber-400")}
      {seg(not, "bg-zinc-300")}
    </span>
  );
}

function isPast(d: Date) {
  return d.getTime() < Date.now();
}
