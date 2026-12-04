import { demoAiOn } from "@/lib/demo-ai";
import Link from "next/link";
import { BarChart2, Heart, MessageCircle, Play, Quote, Repeat2 } from "lucide-react";
import { tweetDate, tweetText } from "@/lib/web";
import { MediaBackfill, PostsToolbar, SyncOlderButton } from "@/components/posts-toolbar";
import { CategorySelect } from "@/components/category-select";
import { AnalyzeButton } from "@/components/analyze-button";
import { activeBusiness, dataMode, listPosts, postsMissingMedia, previewEngagementImport, syncRecentPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates, env } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { compact } from "@/lib/utils";
import { currentUser } from "@/lib/session";
import { PostsFilter } from "@/components/posts-filter";
import { parseMedia } from "@/components/post-media";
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

/** Thumbnail, two-line text, then date · stats · tag. Clicks fall through to the row link except on the tag. */
function PostRowBody({ post: p }: { post: PostRow }) {
  const media = parseMedia(p.media);
  const first = media[0];
  const text = tweetText(p.text);
  return (
    <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3.5 [&_a]:pointer-events-auto [&_select]:pointer-events-auto">
      <div className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
        {first ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={first.url} alt="" loading="lazy" className="size-full object-cover" />
            {first.type !== "photo" && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                <Play className="size-4 fill-white text-white" />
              </span>
            )}
            {media.length > 1 && (
              <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-4 text-white">+{media.length - 1}</span>
            )}
          </>
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground/50">
            <Quote className="size-5" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 min-h-10 text-[14px] leading-5 text-foreground" title={text}>
          {text || <span className="text-muted-foreground">(no text)</span>}
        </p>
        <div className="mt-1.5 flex items-center gap-3.5 text-[12px] text-muted-foreground">
          {p.source === "live" && p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" className="w-14 shrink-0 hover:text-foreground hover:underline" title={`${new Date(p.created_at).toLocaleString()} · open on X`}>
              {tweetDate(p.created_at)}
            </a>
          ) : (
            <span className="w-14 shrink-0">{tweetDate(p.created_at)}</span>
          )}
          <Stat icon={MessageCircle} n={p.replies} title="Replies" />
          <Stat icon={Repeat2} n={p.reposts + p.quotes} title="Reposts and quotes" />
          <Stat icon={Heart} n={p.likes} title="Likes" />
          <Stat icon={BarChart2} n={p.impressions} title="Views" />
          <span className="ml-1 hidden sm:inline">
            <CategorySelect postId={p.id} value={p.category} />
          </span>
        </div>
      </div>
    </div>
  );
}

/** Qualified / maybe pills and the scanned count, or a quiet "Not scanned". */
function LeadResults({ post: p, href }: { post: PostRow; href: string }) {
  if (!p.engagement_fetched_at) return <span className="text-[12px] text-muted-foreground/70">Not scanned</span>;
  return (
    <Link href={href} className="block space-y-1 rounded-md hover:opacity-80">
      <div className="flex items-center gap-1">
        <span
          className={p.qualified > 0 ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"}
          title="Qualified"
        >
          <span className={p.qualified > 0 ? "size-1.5 rounded-full bg-emerald-500" : "size-1.5 rounded-full bg-muted-foreground/40"} />
          <span className="tabular-nums">{p.qualified}</span> qualified
        </span>
        <span
          className={p.maybe > 0 ? "inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"}
          title="Maybe"
        >
          <span className={p.maybe > 0 ? "size-1.5 rounded-full bg-amber-400" : "size-1.5 rounded-full bg-muted-foreground/40"} />
          <span className="tabular-nums">{p.maybe}</span> maybe
        </span>
      </div>
      <div className="text-[11px] text-muted-foreground">
        of <span className="tabular-nums">{p.accessible}</span> {p.accessible === 1 ? "person" : "people"}
        {p.monitor ? <span title="Auto-monitor is on"> · auto</span> : null}
      </div>
    </Link>
  );
}

function Stat({ icon: Icon, n, title }: { icon: typeof Heart; n: number | null; title: string }) {
  return (
    <span className="inline-flex w-12 shrink-0 items-center gap-1" title={title}>
      <Icon className="size-3.5" />
      <span className="tabular-nums">{compact(n)}</span>
    </span>
  );
}
