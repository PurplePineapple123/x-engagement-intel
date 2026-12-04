import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Heart, MessageCircle, Quote, Repeat2 } from "lucide-react";
import { LeadList } from "@/components/lead-list";
import { AnalyzeButton } from "@/components/analyze-button";
import { ScoreButton } from "@/components/score-button";
import { estimateScoringCost, scoreSummary } from "@/lib/scoring";
import { activeBusiness, audience, getPost, previewEngagementImport } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { enrichmentReady, estimateEnrichment } from "@/lib/enrichment";
import { decodeEntities } from "@/lib/web";
import { parseMedia } from "@/components/post-media";
import { XPostCard } from "@/components/x-post-card";
import { currentUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export default async function PostAudiencePage(props: PageProps<"/posts/[id]">) {
  const { id } = await props.params;
  const postId = decodeURIComponent(id);
  const biz = await activeBusiness();
  const post = await getPost(postId, biz.id);
  if (!post) notFound();
  const rows = await audience({ businessId: biz.id, postId, mode: post.source });
  const coverage = post.coverage ? (JSON.parse(post.coverage) as Record<string, { accessible: number; note: string }>) : null;
  const aiOn = gates.autoQualification();
  const summary = await scoreSummary(post.id, biz.id);
  const scoredAny = summary.qualified + summary.maybe + summary.not > 0;
  const estimate = previewEngagementImport(post);
  const expectedPeople = estimate.lines.reduce((n, l) => n + l.userReads, 0);
  const analysed = Boolean(post.engagement_fetched_at);
  const me = await currentUser();

  const signals = [
    { key: "like", icon: Heart, total: post.likes },
    { key: "reply", icon: MessageCircle, total: post.replies },
    { key: "repost", icon: Repeat2, total: post.reposts },
    { key: "quote", icon: Quote, total: post.quotes },
  ];
  const coverageNote = coverage
    ? Object.values(coverage)
        .map((c) => c.note)
        .filter((n) => /at most|older than/.test(n))
        .join(" ")
    : "";

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <Link href="/" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Posts
      </Link>

      <section className="rounded-xl border border-border bg-card px-6 py-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <XPostCard
            author={{ name: me?.name ?? null, username: me?.username ?? "you", avatarUrl: me?.avatar_url ?? null }}
            text={decodeEntities(post.text)}
            media={parseMedia(post.media)}
            createdAt={post.created_at}
            url={post.url}
            live={post.source === "live"}
            views={post.impressions}
            stats={signals.map((s) => ({
              key: s.key,
              total: s.total,
              title: coverage?.[s.key] ? `${coverage[s.key].accessible} of ${s.total} readable. ${coverage[s.key].note}` : undefined,
            }))}
          />
          <div className="flex flex-wrap items-start justify-end gap-1">
            <AnalyzeButton
              postId={post.id}
              analysed={analysed}
              mode={post.source}
              estimate={estimate}
              aiEstimate={aiOn ? estimateScoringCost(expectedPeople) : null}
              remaining={(await budget()).remaining}
              blockedReason={post.source === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null}
              hideReview
            />
            {analysed && aiOn && (
              <ScoreButton
                postId={post.id}
                unscored={summary.unscored + summary.returning}
                returning={summary.returning}
                estimate={estimateScoringCost(summary.unscored + summary.returning)}
                scoredAny={scoredAny}
              />
            )}
          </div>
        </div>
      </section>

      {analysed ? (
        <>
          <section className="my-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="Qualified" value={summary.qualified} tone="text-emerald-600" />
            <Tile label="Maybe" value={summary.maybe} tone="text-amber-600" />
            <Tile label="Not a fit" value={summary.not} />
            <Tile label="People found" value={rows.length} sub={`$${post.cost.toFixed(2)} ${post.source === "live" ? "spent" : "simulated"}`} />
          </section>
          {!scoredAny && (
            <p className="mb-4 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
              {aiOn ? "Nobody on this post has been scored yet. Use the button above to score them." : "AI scoring is off. Set AI_SCORING=on and ANTHROPIC_API_KEY to sort people automatically."}
            </p>
          )}
          <LeadList
            items={rows}
            enrich={post.source === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), remaining: (await budget()).remaining } : undefined}
          />
          {coverageNote && <p className="mt-3 text-xs text-muted-foreground">{coverageNote}</p>}
        </>
      ) : (
        <div className="mt-6 rounded-xl border border-dashed border-border py-16 text-center">
          <p className="font-medium">Find out who engaged with this post</p>
          <p className="mt-1 text-sm text-muted-foreground">Click “Find leads” above. You’ll see the cost before anything runs.</p>
        </div>
      )}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", tone)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
