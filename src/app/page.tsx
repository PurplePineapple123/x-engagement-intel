import { demoAiOn } from "@/lib/demo-ai";
import Link from "next/link";
import { MediaBackfill, PostsToolbar, SyncOlderButton } from "@/components/posts-toolbar";
import { LeadResults, PostRowBody } from "@/components/post-row";
import { AnalyzeButton } from "@/components/analyze-button";
import { activeBusiness, dataMode, listPosts, postsMissingMedia, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates, env } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { currentUser } from "@/lib/session";
import { PostsFilter } from "@/components/posts-filter";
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
  const aiOn = gates.autoQualification() || demoAiOn();
  const missingMedia = mode === "live" ? await postsMissingMedia() : 0;

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Your posts</h1>
          <p className="mt-1 text-sm text-muted-foreground">Pick a post to find the people who engaged with it, sorted by fit for {biz.name}.</p>
        </div>
        <PostsToolbar mode={mode} syncOptions={syncOptions} />
      </div>

      {missingMedia > 0 && <MediaBackfill count={missingMedia} />}
      <PostsFilter range={range} from={from} to={to} sort={sort} shown={posts.length} total={total} />

      <ul className="overflow-hidden rounded-xl border border-border bg-card">
        {posts.length > 0 && (
          <li className="hidden items-center gap-4 border-b border-border bg-muted/40 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:flex">
            <span className="flex-1">Post</span>
            <span className="w-40">Leads found</span>
            <span className="w-[148px]" />
          </li>
        )}
        {posts.map((p) => {
          const est = previewEngagementImport(p);
          const people = est.lines.reduce((n, l) => n + l.userReads, 0);
          const href = `/posts/${encodeURIComponent(p.id)}`;
          return (
            <li key={p.id} className="group relative flex items-center gap-4 border-b border-border px-4 py-2.5 transition-colors last:border-b-0 hover:bg-muted/50">
              <Link href={href} className="absolute inset-0 z-0" aria-label="Open post" />
              <PostRowBody post={p} />
              <div className="relative z-10 hidden w-40 shrink-0 md:block">
                <LeadResults post={p} href={href} />
              </div>
              <div className="relative z-10 w-[148px] shrink-0">
                <AnalyzeButton
                  compact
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
