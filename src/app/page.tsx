import Link from "next/link";
import { Heart, MessageCircle, Repeat2 } from "lucide-react";
import { PostsToolbar } from "@/components/posts-toolbar";
import { CategorySelect } from "@/components/category-select";
import { AnalyzeButton } from "@/components/analyze-button";
import { activeBusiness, dataMode, listPosts, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates, env } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { compact, fmtDate } from "@/lib/utils";
import { currentUser } from "@/lib/session";

export default async function PostsPage() {
  const mode = await dataMode();
  const biz = await activeBusiness();
  let posts = await listPosts(biz.id, mode);
  if (mode === "synthetic" && posts.length === 0) {
    await syncRecentPosts(20); // first run: load synthetic fixtures
    posts = await listPosts(biz.id, mode);
  }
  const b = await budget();
  const unit = env.appOwner() && (await currentUser())?.is_admin ? X_PRICING.ownedRead : X_PRICING.postRead;
  const syncEstimate = `Sync reads up to 20 of your posts: ≤ $${(20 * unit).toFixed(3)}.`;
  const blocked = mode === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const aiOn = gates.autoQualification();

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Your posts</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick a post to find the people who engaged with it, sorted by fit for {biz.name}.</p>
        </div>
        <PostsToolbar mode={mode} syncEstimate={syncEstimate} />
      </div>

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {posts.map((p) => {
          const est = previewEngagementImport(p);
          const people = est.lines.reduce((n, l) => n + l.userReads, 0);
          return (
            <li key={p.id} className="flex items-center gap-6 px-5 py-4 hover:bg-muted/30">
              <div className="min-w-0 flex-1">
                <Link href={`/posts/${encodeURIComponent(p.id)}`} className="line-clamp-2 text-[15px] hover:underline">
                  {p.text}
                </Link>
                <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span>{fmtDate(p.created_at)}</span>
                  <span>{compact(p.impressions)} views</span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="size-3.5" />
                    {compact(p.likes)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageCircle className="size-3.5" />
                    {compact(p.replies)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Repeat2 className="size-3.5" />
                    {compact(p.reposts + p.quotes)}
                  </span>
                  <CategorySelect postId={p.id} value={p.category} />
                </div>
              </div>
              <div className="w-28 text-right">
                {p.engagement_fetched_at ? (
                  <>
                    <div className="text-lg font-semibold text-emerald-600 tabular-nums">{p.qualified}</div>
                    <div className="text-xs text-muted-foreground">qualified of {p.accessible}</div>
                  </>
                ) : (
                  <div className="text-xs text-muted-foreground">Not scanned</div>
                )}
              </div>
              <div className="w-48 text-right">
                <AnalyzeButton
                  postId={p.id}
                  analysed={Boolean(p.engagement_fetched_at)}
                  mode={p.source}
                  estimate={est}
                  aiEstimate={aiOn ? estimateScoringCost(people) : null}
                  remaining={b.remaining}
                  blockedReason={p.source === "live" ? blocked : null}
                />
              </div>
            </li>
          );
        })}
        {posts.length === 0 && <li className="py-14 text-center text-sm text-muted-foreground">No posts yet. Sync your recent posts or paste a post URL.</li>}
      </ul>
    </div>
  );
}
