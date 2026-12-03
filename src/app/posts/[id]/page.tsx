import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import { AudienceTable } from "@/components/audience-table";
import { AnalyzeButton } from "@/components/analyze-button";
import { ScoreButton } from "@/components/score-button";
import { estimateScoringCost, scoreSummary } from "@/lib/scoring";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { activeBusiness, audience, getPost, previewEngagementImport } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { compact, fmtDate } from "@/lib/utils";

export default async function PostAudiencePage(props: PageProps<"/posts/[id]">) {
  const { id } = await props.params;
  const postId = decodeURIComponent(id);
  const biz = await activeBusiness();
  const post = await getPost(postId, biz.id);
  if (!post) notFound();
  const rows = await audience({ businessId: biz.id, postId, mode: post.source });
  const coverage = post.coverage ? (JSON.parse(post.coverage) as Record<string, { accessible: number; note: string }>) : null;
  const totals: Record<string, number> = { like: post.likes, repost: post.reposts, quote: post.quotes, reply: post.replies };
  const aiOn = gates.autoQualification();
  const summary = await scoreSummary(post.id, biz.id);
  const scoredAny = summary.qualified + summary.maybe + summary.not > 0;
  const estimate = previewEngagementImport(post);
  const expectedPeople = estimate.lines.reduce((n, l) => n + l.userReads, 0);
  const label = (t: string) => ({ like: "Likes", repost: "Reposts", quote: "Quotes", reply: "Replies" })[t] ?? t;

  return (
    <div>
      <PageHeader title="Audience review" description={<Link href="/" className="hover:underline">← Posts</Link>}>
        <AnalyzeButton
          postId={post.id}
          analysed={Boolean(post.engagement_fetched_at)}
          mode={post.source}
          estimate={estimate}
          aiEstimate={aiOn ? estimateScoringCost(expectedPeople) : null}
          remaining={(await budget()).remaining}
          blockedReason={post.source === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null}
        />
      </PageHeader>
      <div className="grid gap-4 px-6 py-4 lg:grid-cols-[1fr_380px]">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm whitespace-pre-line">{post.text}</p>
            <div className="mt-2 flex gap-3 text-xs text-muted-foreground">
              <span>{fmtDate(post.created_at)}</span>
              <span>{compact(post.impressions)} impressions</span>
              {post.source === "live" && (
                <a href={post.url} target="_blank" rel="noreferrer" className="hover:text-foreground">
                  View on X ↗
                </a>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Total vs. accessible</CardTitle>
          </CardHeader>
          <CardContent>
            <table className="w-full text-xs">
              <tbody>
                {["like", "repost", "quote", "reply"].map((t) => (
                  <tr key={t} className="border-b border-border last:border-0">
                    <td className="py-1.5">{label(t)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap tabular-nums">
                      {coverage?.[t] ? coverage[t].accessible : "—"} <span className="text-muted-foreground">/ {compact(totals[t])}</span>
                    </td>
                    <td className="py-1.5 pl-3 text-muted-foreground">{coverage?.[t]?.note ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 text-xs text-muted-foreground">
              {rows.length} distinct accounts · ${post.cost.toFixed(3)} {post.source === "live" ? "estimated X spend" : "simulated"}
            </div>
          </CardContent>
        </Card>
      </div>
      {post.engagement_fetched_at && (
        <div className="flex flex-wrap items-center gap-6 px-6 pb-4">
          {scoredAny ? (
            <div className="flex gap-6 text-sm">
              <Stat n={summary.qualified} label="Qualified" tone="text-emerald-700" />
              <Stat n={summary.maybe} label="Maybe" tone="text-amber-700" />
              <Stat n={summary.not} label="Not qualified" tone="text-muted-foreground" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {aiOn ? "Nobody on this post has been scored yet." : "AI scoring is off (set AI_SCORING=on and ANTHROPIC_API_KEY)."}
            </p>
          )}
          {aiOn && (
            <div className="ml-auto">
              <ScoreButton postId={post.id} unscored={summary.unscored} estimate={estimateScoringCost(summary.unscored)} scoredAny={scoredAny} />
            </div>
          )}
        </div>
      )}
      <div className="px-6 pb-10">
        {post.engagement_fetched_at ? (
          <AudienceTable items={rows} postLabels={{ [post.id]: "this post" }} showSource={false} />
        ) : (
          <div className="rounded-lg border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            Engagement hasn&apos;t been retrieved for this post yet. Use “Analyze audience” above to see the cost first.
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div>
      <div className={`text-2xl font-semibold tabular-nums ${tone}`}>{n}</div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}
