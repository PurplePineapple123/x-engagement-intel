import Link from "next/link";
import { Heart, MessageCircle, Repeat2 } from "lucide-react";
import { PostsToolbar, SyncOlderButton } from "@/components/posts-toolbar";
import { CategorySelect } from "@/components/category-select";
import { AnalyzeButton } from "@/components/analyze-button";
import { activeBusiness, dataMode, listPosts, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates, env } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { compact, fmtDate } from "@/lib/utils";
import { currentUser } from "@/lib/session";
import { decodeEntities } from "@/lib/web";
import { PostsFilter } from "@/components/posts-filter";
import { parseMedia, PostThumbs } from "@/components/post-media";
import { OLDER_PAGE, SYNC_RANGES } from "@/lib/sync-ranges";
import type { PostRow } from "@/lib/data";

const SORTERS: Record<string, (a: PostRow, b: PostRow) => number> = {
  newest: (a, b) => b.created_at.localeCompare(a.created_at),
  oldest: (a, b) => a.created_at.localeCompare(b.created_at),
  engagement: (a, b) => b.likes + b.replies + b.reposts + b.quotes - (a.likes + a.replies + a.reposts + a.quotes),
  likes: (a, b) => b.likes - a.likes,
  replies: (a, b) => b.replies - a.replies,
  views: (a, b) => (b.impressions ?? -1) - (a.impressions ?? -1),
  qualified: (a, b) => b.qualified - a.qualified,
};
/** Posts created inside the chosen window (a preset of the last N days, or a custom from/to). */
function inRange(posts: PostRow[], range: string, from: string, to: string) {
  const startMs = ["7", "30", "90"].includes(range) ? Date.now() - Number(range) * 86_400_000 : from ? Date.parse(`${from}T00:00:00`) : null;
  const endMs = to ? Date.parse(`${to}T23:59:59.999`) : null;
  return posts.filter((p) => {
    const t = Date.parse(p.created_at);
    return (startMs == null || t >= startMs) && (endMs == null || t <= endMs);
  });
}
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export default async function PostsPage(props: PageProps<"/">) {
  const sp = await props.searchParams;
  const range = typeof sp.range === "string" && ["7", "30", "90", "all", "custom"].includes(sp.range) ? sp.range : "all";
  const from = range === "custom" && isDay(sp.from) ? sp.from : "";
  const to = range === "custom" && isDay(sp.to) ? sp.to : "";
  const sort = typeof sp.sort === "string" && sp.sort in SORTERS ? sp.sort : "newest";
  const mode = await dataMode();
  const biz = await activeBusiness();
  let posts = await listPosts(biz.id, mode);
  if (mode === "synthetic" && posts.length === 0) {
    await syncRecentPosts(20); // first run: load synthetic fixtures
    posts = await listPosts(biz.id, mode);
  }
  const total = posts.length;
  posts = inRange(posts, range, from, to).sort(SORTERS[sort]);
  const b = await budget();
  const unit = env.appOwner() && (await currentUser())?.is_admin ? X_PRICING.ownedRead : X_PRICING.postRead;
  const syncOptions = Object.entries(SYNC_RANGES).map(([value, r]) => ({
    value,
    label: r.label,
    estimate: `Reads up to ${r.limit} of your posts${r.days ? ` from the ${r.label.toLowerCase()}` : ""}: ≤ $${(r.limit * (unit + X_PRICING.mediaRead)).toFixed(3)} (images included).`,
  }));
  const blocked = mode === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const aiOn = gates.autoQualification();

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Your posts</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick a post to find the people who engaged with it, sorted by fit for {biz.name}.</p>
        </div>
        <PostsToolbar mode={mode} syncOptions={syncOptions} />
      </div>

      <PostsFilter range={range} from={from} to={to} sort={sort} shown={posts.length} total={total} />

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {posts.map((p) => {
          const est = previewEngagementImport(p);
          const people = est.lines.reduce((n, l) => n + l.userReads, 0);
          return (
            <li key={p.id} className="flex items-center gap-6 px-5 py-4 hover:bg-muted/30">
              <PostThumbs media={parseMedia(p.media)} max={2} />
              <div className="min-w-0 flex-1">
                <Link href={`/posts/${encodeURIComponent(p.id)}`} className="line-clamp-2 text-[15px] hover:underline">
                  {decodeEntities(p.text)}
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
        {posts.length === 0 && (
          <li className="py-14 text-center text-sm text-muted-foreground">
            {total === 0 ? "No posts yet. Sync your recent posts or paste a post URL." : "No posts in this date range. Try a wider range, or sync older posts."}
          </li>
        )}
      </ul>
      {total > 0 && (
        <div className="mt-4 flex justify-center">
          <SyncOlderButton label={`Sync ${OLDER_PAGE} older posts · ≈ $${(OLDER_PAGE * (unit + X_PRICING.mediaRead)).toFixed(2)} max`} />
        </div>
      )}
    </div>
  );
}
