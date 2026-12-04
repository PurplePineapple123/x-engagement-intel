import { demoAiOn } from "@/lib/demo-ai";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, BarChart2, Heart, Info, MessageCircle, Quote, Repeat2 } from "lucide-react";
import { LeadList } from "@/components/lead-list";
import { AnalyzeButton } from "@/components/analyze-button";
import { ScoreButton } from "@/components/score-button";
import { estimateScoringCost, scoreSummary } from "@/lib/scoring";
import { activeBusiness, audience, competitorLikesReadable, getPost, previewEngagementImport, removedSummary } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { enrichmentReady, estimateEnrichment } from "@/lib/enrichment";
import { parseMedia, PostThumbs } from "@/components/post-media";
import { Tweet } from "@/components/tweet";
import { currentUser } from "@/lib/session";
import { cn, compact } from "@/lib/utils";
import { MonitorToggle } from "@/components/monitor-toggle";
import { monitorDailyEstimate, monitorStopsAt } from "@/lib/monitor";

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
    <div className="mx-auto max-w-6xl px-8 py-6">
      <Link
        href={isCompetitor ? `/competitors?c=${post.competitor_id}` : "/"}
        className="mb-2 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> {isCompetitor ? "Competitors" : "Posts"}
      </Link>

      {/* One compact card: the post on the left, its thumbnail on the right, then results and every action in a single bar. */}
      <section className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="flex gap-4 px-4 pt-3 pb-2.5">
          <div className="min-w-0 flex-1">
            <Tweet
              author={
                isCompetitor
                  ? { name: post.comp_name, username: post.comp_username ?? "competitor", avatarUrl: post.comp_avatar }
                  : { name: me?.name ?? null, username: me?.username ?? "you", avatarUrl: me?.avatar_url ?? null }
              }
              text={post.text}
              createdAt={post.created_at}
              url={post.source === "live" ? post.url : null}
              clamp
              footer={
                <div className="mt-1.5 flex max-w-md items-center justify-between text-[13px] text-muted-foreground">
                  {signals.map((s) => (
                    <span
                      key={s.key}
                      className="inline-flex items-center gap-1.5"
                      title={coverage?.[s.key] ? `${s.label}: ${coverage[s.key].accessible} of ${s.total} readable. ${coverage[s.key].note}` : s.label}
                    >
                      <s.icon className="size-4" />
                      <span className="tabular-nums">{compact(s.total)}</span>
                    </span>
                  ))}
                  <span className="inline-flex items-center gap-1.5" title="Views">
                    <BarChart2 className="size-4" />
                    <span className="tabular-nums">{compact(post.impressions)}</span>
                  </span>
                </div>
              }
            />
          </div>
          {media.length > 0 && (
            <a href={post.url} target="_blank" rel="noreferrer" className="shrink-0 self-start hover:opacity-90" title="Open on X">
              <PostThumbs media={media} size={media.length > 1 ? 64 : 96} max={2} />
            </a>
          )}
        </div>
        {isCompetitor && (
          <div className="border-t border-border bg-violet-500/5 px-4 py-1.5 text-xs text-violet-800">
            Competitor post{post.comp_company ? ` · ${post.comp_company}` : ""}. People found here are marked &ldquo;via @{post.comp_username}&rdquo; in All leads.
            {analysed && coverage?.like && post.likes > 0 && ` X returned ${coverage.like.accessible} of ${compact(post.likes)} likers.`}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border bg-muted/30 px-4 py-2">
          {analysed ? (
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <VerdictBar qualified={summary.qualified} maybe={summary.maybe} not={summary.not} />
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap tabular-nums">
                <Count n={summary.qualified} label="qualified" dot="bg-emerald-500" strong="text-emerald-700" />
                <Count n={summary.maybe} label="maybe" dot="bg-amber-500" strong="text-amber-700" />
                <Count n={summary.not} label="not a fit" dot="bg-zinc-300" />
              </span>
              <span className="whitespace-nowrap text-[13px] text-muted-foreground">
                · {rows.length} people
                {summary.removed > 0 && (
                  <Link href="/audience/removed" className="hover:text-foreground hover:underline" title="Hidden here and skipped on rescans">
                    {" "}
                    · {summary.removed} removed
                  </Link>
                )}{" "}
                · <span title={`Last scanned ${new Date(post.engagement_fetched_at!).toLocaleString()}`}>{ago(post.engagement_fetched_at!)}</span> · $
                {post.cost.toFixed(2)}
                {post.source === "live" ? "" : " simulated"}
                {coverageNote && (
                  <span title={coverageNote} className="ml-1 inline-flex translate-y-[2px] cursor-help">
                    <Info className="size-3.5" />
                  </span>
                )}
              </span>
            </div>
          ) : (
            <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
              <span className="size-2 rounded-full bg-zinc-300" />
              Not scanned yet. You&apos;ll see the cost before anything runs.
            </span>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2">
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
            {analysed && aiOn && (
              <ScoreButton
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
            />
          </div>
        </div>
      </section>

      {analysed ? (
        <div className="mt-4">
          {!scoredAny && (
            <p className="mb-4 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
              {aiOn ? "Nobody on this post has been scored yet. Use the button above to score them." : "AI scoring is off. Set AI_SCORING=on and ANTHROPIC_API_KEY to sort people automatically."}
            </p>
          )}
          <LeadList
            items={rows}
            removedCount={(await removedSummary(post.source)).removed}
            enrich={post.source === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), remaining } : undefined}
          />
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          Nobody listed yet. Use <span className="font-medium text-foreground">Find leads</span> above to see who replied, quoted, reposted and liked, sorted by fit.
        </p>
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

function Count({ n, label, dot, strong }: { n: number; label: string; dot: string; strong?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={cn("size-1.5 rounded-full", dot)} />
      <span className={cn("font-semibold", n ? strong ?? "text-foreground" : "text-muted-foreground")}>{n}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

function isPast(d: Date) {
  return d.getTime() < Date.now();
}
