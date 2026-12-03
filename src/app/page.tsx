import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { PostsToolbar } from "@/components/posts-toolbar";
import { CategorySelect } from "@/components/category-select";
import { AnalyzeButton } from "@/components/analyze-button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { activeBusiness, dataMode, listPosts, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates, env } from "@/lib/config";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { compact, fmtDate } from "@/lib/utils";

export default async function PostsPage() {
  const mode = await dataMode();
  const biz = await activeBusiness();
  let posts = await listPosts(biz.id, mode);
  if (mode === "synthetic" && posts.length === 0) {
    await syncRecentPosts(20); // first run: load synthetic fixtures
    posts = await listPosts(biz.id, mode);
  }
  const b = await budget();
  const unit = env.appOwner() ? X_PRICING.ownedRead : X_PRICING.postRead;
  const syncEstimate = `Sync reads up to 20 of your posts: ≤ $${(20 * unit).toFixed(3)}${env.appOwner() ? " (owned-read rate)" : ""}.`;
  const blocked = mode === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off until X confirms the use case (X_LIVE_ENGAGEMENT)." : null;

  return (
    <div>
      <PageHeader
        title="Posts"
        description={
          <>
            Total engagement is what X reports publicly. <span className="font-medium text-foreground">Accessible</span> is the subset of accounts the API
            actually returned (likers are capped at {X_PRICING.likingUsersCap} per post).
          </>
        }
      >
        <PostsToolbar mode={mode} syncEstimate={syncEstimate} />
      </PageHeader>
      <div className="px-6 py-4">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[38%]">Post</TableHead>
              <TableHead>Experiment arm</TableHead>
              <TableHead className="text-right">Impr.</TableHead>
              <TableHead className="text-right">Likes</TableHead>
              <TableHead className="text-right">Replies</TableHead>
              <TableHead className="text-right">Reposts</TableHead>
              <TableHead className="text-right" title="Distinct accounts returned by the API">
                Accessible
              </TableHead>
              <TableHead className="text-right" title={`Manually marked relevant for ${biz.name}`}>
                Relevant
              </TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {posts.map((p) => {
              const total = p.likes + p.replies + p.reposts + p.quotes;
              return (
                <TableRow key={p.id}>
                  <TableCell className="max-w-0">
                    <Link href={`/posts/${encodeURIComponent(p.id)}`} className="line-clamp-2 text-sm hover:underline">
                      {p.text}
                    </Link>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                      {fmtDate(p.created_at)}
                      {p.source === "live" && (
                        <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-foreground">
                          View on X ↗
                        </a>
                      )}
                      {p.source === "synthetic" && <Badge variant="warning">synthetic</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>
                    <CategorySelect postId={p.id} value={p.category} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{compact(p.impressions)}</TableCell>
                  <TableCell className="text-right tabular-nums">{compact(p.likes)}</TableCell>
                  <TableCell className="text-right tabular-nums">{compact(p.replies)}</TableCell>
                  <TableCell className="text-right tabular-nums">{compact(p.reposts + p.quotes)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {p.engagement_fetched_at ? (
                      <span title={`${p.accessible} accessible of ${total} total engagements`}>
                        {p.accessible}
                        <span className="text-muted-foreground"> / {compact(total)}</span>
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {p.engagement_fetched_at ? (
                      <span>
                        {p.relevant}
                        <span className="text-muted-foreground"> ({p.reviewed} rev.)</span>
                      </span>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">${p.cost.toFixed(2)}</TableCell>
                  <TableCell className="text-right">
                    <AnalyzeButton
                      postId={p.id}
                      analysed={Boolean(p.engagement_fetched_at)}
                      mode={p.source}
                      estimate={previewEngagementImport(p)}
                      remaining={b.remaining}
                      blockedReason={p.source === "live" ? blocked : null}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
            {posts.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="py-10 text-center text-muted-foreground">
                  No posts yet. Sync your recent posts or paste a post URL.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
