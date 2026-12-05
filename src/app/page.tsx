import Link from "next/link";
import { postSort, sortPosts } from "@/lib/post-sort";
import { Info } from "lucide-react";
import { redirect } from "next/navigation";
import { demoAiOn } from "@/lib/demo-ai";
import { MediaBackfill, PostsToolbar, SyncOlderButton } from "@/components/posts-toolbar";
import { PostsFeed, type FeedPost } from "@/components/posts-feed";
import { activeBusiness, dataMode, listPosts, postsMissingMedia, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { MONITOR, monitorDailyEstimate, ownAutoSchedule } from "@/lib/monitor";
import { gates, env } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { scoringBrandCount } from "@/lib/brands";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { currentUser } from "@/lib/session";
import { Landing } from "@/components/landing";
import { PostsFilter } from "@/components/posts-filter";
import { parseMedia } from "@/components/post-media";
import { OLDER_PAGE, SYNC_RANGES } from "@/lib/sync-ranges";
import type { PostRow } from "@/lib/data";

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
  // New accounts start with the guided first run (website → ICP → posts → first scan).
  const viewer = await currentUser();
  // Signed out: the public landing page.
  if (!viewer) return <Landing />;
  if (!viewer.onboarded_at) redirect("/welcome");
  const range = typeof sp.range === "string" && ["7", "30", "90", "all", "custom"].includes(sp.range) ? sp.range : "all";
  const from = range === "custom" && isDay(sp.from) ? sp.from : "";
  const to = range === "custom" && isDay(sp.to) ? sp.to : "";
  const { sort, dir } = postSort(sp);
  const mode = await dataMode();
  const biz = await activeBusiness();
  const brands = await scoringBrandCount();
  let posts = await listPosts(biz.id, mode);
  if (mode === "synthetic" && posts.length === 0) {
    await syncRecentPosts(20); // first run: load synthetic fixtures
    posts = await listPosts(biz.id, mode);
  }
  const total = posts.length;
  posts = sortPosts(inRange(posts, range, from, to), sort, dir);
  const b = await budget();
  const unit = env.appOwner() && (await currentUser())?.is_admin ? X_PRICING.ownedRead : X_PRICING.postRead;
  const syncOptions = Object.entries(SYNC_RANGES).map(([value, r]) => ({
    value,
    label: r.label,
    estimate: `Reads up to ${r.limit} of your posts${r.days ? ` from the ${r.label.toLowerCase()}` : ""}: ≤ $${(r.limit * (unit + X_PRICING.mediaRead)).toFixed(3)} (images included).`,
  }));
  // Auto-check new posts: what one new post typically costs a day while it's auto-monitored, from your 5 newest posts.
  const sample = [...(await listPosts(biz.id, mode))].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
  const perDay = sample.length ? sample.reduce((s, p) => s + monitorDailyEstimate(p), 0) / sample.length : 0;
  const auto = { ...(await ownAutoSchedule(viewer.id)), perDay, perPost: unit + X_PRICING.mediaRead, days: MONITOR.stopAfterDays };
  const blocked = mode === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const aiOn = gates.autoQualification() || demoAiOn();
  const missingMedia = mode === "live" ? await postsMissingMedia() : 0;

  const u = await currentUser();
  const author = { username: u?.username ?? "you", avatarUrl: u?.avatar_url ?? null };
  const q = typeof sp.q === "string" ? sp.q : "";
  const feed: FeedPost[] = posts.map((p) => {
    const est = previewEngagementImport(p);
    const people = est.lines.reduce((n, l) => n + l.userReads, 0);
    return {
      id: p.id,
      text: p.text,
      url: p.source === "live" ? p.url : null,
      createdAt: p.created_at,
      media: parseMedia(p.media),
      category: p.category,
      replies: p.replies,
      reposts: p.reposts + p.quotes,
      likes: p.likes,
      views: p.impressions,
      scanned: Boolean(p.engagement_fetched_at),
      qualified: p.qualified,
      maybe: p.maybe,
      people: p.accessible,
      monitor: Boolean(p.monitor),
      source: p.source,
      estimate: est,
      aiEstimate: aiOn ? estimateScoringCost(people) * brands : null,
      blockedReason: p.source === "live" ? blocked : null,
      author,
    };
  });

  return (
    <div className="pb-10">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-5 py-3 md:px-6">
        <h1 className="text-[17px] font-semibold">Your posts</h1>
        <span className="text-[13px] text-muted-foreground tabular-nums">{total} synced</span>
        <span className="inline-flex cursor-help text-muted-foreground" data-tip={`Pick a post to find the people who liked, replied, reposted or quoted it, sorted by fit for ${biz.name}.`}>
          <Info className="size-3.5" />
        </span>
        <div className="ml-auto">
          <PostsToolbar mode={mode} syncOptions={syncOptions} auto={auto} />
        </div>
      </header>

      <div className="px-5 pt-4 md:px-6">
        {!biz.icp?.trim() && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-2.5">
            <p className="text-[13px] text-muted-foreground">
              <span className="font-medium text-foreground">Leads are scored against your ideal customer,</span> and yours isn&apos;t set yet.
            </p>
            <Link href="/welcome?again=1" className="shrink-0 rounded-lg bg-foreground px-3 py-1.5 text-[13px] font-medium text-background hover:opacity-90">
              Set it up
            </Link>
          </div>
        )}
        {missingMedia > 0 && <MediaBackfill count={missingMedia} />}
        <PostsFeed
          posts={feed}
          remaining={b.remaining}
          initialQuery={q}
          controls={<PostsFilter bare range={range} from={from} to={to} sort={sort} dir={dir} shown={posts.length} total={total} />}
          emptyText={total === 0 ? "No posts yet. Sync your recent posts, or use Check a post to add one by link." : "No posts in this date range. Try a wider range, or sync older posts."}
          footer={total > 0 ? <SyncOlderButton label={`Sync ${OLDER_PAGE} older posts · ≈ $${(OLDER_PAGE * (unit + X_PRICING.mediaRead)).toFixed(2)} max`} /> : null}
        />
      </div>
    </div>
  );
}
