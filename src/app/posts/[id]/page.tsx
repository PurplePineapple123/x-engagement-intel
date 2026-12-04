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

  const remaining = (await budget()).remaining;
  const blockedReason = post.source === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const stopsAt = monitorStopsAt(post.created_at);
  const tooOld = isPast(stopsAt);

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <Link href="/" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Posts
      </Link>

      {/* Scan bar: status, automation and every action for this post in one place. */}
      <section className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-card px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <span className={cn("size-2 shrink-0 rounded-full", analysed ? "bg-emerald-500" : "bg-zinc-300")} />
          {analysed ? (
            <span className="text-muted-foreground">
              Last scanned <span className="font-medium text-foreground">{ago(post.engagement_fetched_at!)}</span> · {rows.length} people · $
              {post.cost.toFixed(2)} {post.source === "live" ? "spent" : "simulated"}
            </span>
          ) : (
            <span className="text-muted-foreground">Not scanned yet. You&apos;ll see the cost before anything runs.</span>
          )}
        </div>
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
      </section>

      <section className="grid gap-4 md:grid-cols-[minmax(0,1fr)_300px]">
        <div className="rounded-xl border border-border bg-card px-5 py-4">
          <XPostCard
            compact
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
        </div>
        <div className="grid grid-cols-2 content-start gap-3">
          <Tile label="Qualified" value={analysed ? summary.qualified : null} tone="text-emerald-600" />
          <Tile label="Maybe" value={analysed ? summary.maybe : null} tone="text-amber-600" />
          <Tile label="Not a fit" value={analysed ? summary.not : null} />
          <Tile label="People found" value={analysed ? rows.length : null} />
          {coverageNote && <p className="col-span-2 text-xs leading-relaxed text-muted-foreground">{coverageNote}</p>}
          {post.monitor_note && <p className="col-span-2 text-xs text-muted-foreground">Auto-monitor: {post.monitor_note}</p>}
        </div>
      </section>

      {analysed ? (
        <div className="mt-6">
          {!scoredAny && (
            <p className="mb-4 rounded-lg bg-muted px-4 py-3 text-sm text-muted-foreground">
              {aiOn ? "Nobody on this post has been scored yet. Use the button above to score them." : "AI scoring is off. Set AI_SCORING=on and ANTHROPIC_API_KEY to sort people automatically."}
            </p>
          )}
          <LeadList
            items={rows}
            enrich={post.source === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), remaining } : undefined}
          />
        </div>
      ) : (
        <div className="mt-6 rounded-xl border border-dashed border-border py-12 text-center">
          <p className="font-medium">Find out who engaged with this post</p>
          <p className="mt-1 text-sm text-muted-foreground">Click “Find leads” in the bar above.</p>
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

function Tile({ label, value, sub, tone }: { label: string; value: number | null; sub?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-2xl font-semibold tabular-nums", value == null ? "text-muted-foreground/40" : tone)}>{value ?? "—"}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function isPast(d: Date) {
  return d.getTime() < Date.now();
}
