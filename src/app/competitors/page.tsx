import { postSort, sortPosts } from "@/lib/post-sort";
import { type TablePost } from "@/components/post-table";
import { PostsFeed } from "@/components/posts-feed";
import { Info } from "lucide-react";
import { parseMedia } from "@/components/post-media";
import {
  AccountFilter,
  AddCompetitor,
  CompetitorPostsBar,
  CompetitorTable,
  LoadOlderCompetitorPosts,
} from "@/components/competitors";
import type { CompetitorFollowersProps } from "@/components/competitor-followers";
import {
  COMPETITOR_FOLLOWERS,
  competitorFollowerStatus,
  estimateCompetitorFollowers,
} from "@/lib/competitor-followers";
import { getConnection } from "@/lib/platforms/x/oauth";
import { hasFollowsScope } from "@/lib/platforms/x/live";
import { CompetitorSuggestions } from "@/components/competitor-picker";
import {
  competitorEstimate,
  competitorFinderOn,
  listSuggestions,
} from "@/lib/competitor-ai";
import { PostsFilter } from "@/components/posts-filter";
import {
  activeBusiness,
  COMPETITOR_PAGE,
  competitorLikesReadable,
  dataMode,
  listCompetitorPosts,
  listCompetitors,
  competitorPostsSchedule,
  previewEngagementImport,
} from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { scoringBrandCount } from "@/lib/brands";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import type { PostRow } from "@/lib/data";

const DAY = 86_400_000;
const isDay = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

function inRange(posts: PostRow[], range: string, from: string, to: string) {
  const startMs = ["7", "30", "90"].includes(range)
    ? Date.now() - Number(range) * DAY
    : from
      ? Date.parse(`${from}T00:00:00`)
      : null;
  const endMs = to ? Date.parse(`${to}T23:59:59.999`) : null;
  return posts.filter((p) => {
    const t = Date.parse(p.created_at);
    return (startMs == null || t >= startMs) && (endMs == null || t <= endMs);
  });
}

/** Replies and quotes are the readable, high-intent signals; replies are only reachable for 7 days. */
function highSignal(p: PostRow) {
  const fresh =
    Date.now() - Date.parse(p.created_at) <= X_PRICING.recentSearchDays * DAY;
  return (fresh ? p.replies : 0) + p.quotes >= 10;
}

/** Live estimates count AI scoring only when it's on; synthetic mode isn't billed. */
const scoringAvailableHere = (aiOn: boolean, mode: string) =>
  aiOn && mode === "live";

export default async function CompetitorsPage(
  props: PageProps<"/competitors">,
) {
  const sp = await props.searchParams;
  const range =
    typeof sp.range === "string" &&
    ["7", "30", "90", "all", "custom"].includes(sp.range)
      ? sp.range
      : "all";
  const from = range === "custom" && isDay(sp.from) ? sp.from : "";
  const to = range === "custom" && isDay(sp.to) ? sp.to : "";
  const { sort, dir } = postSort(sp);
  const mode = await dataMode();
  const biz = await activeBusiness();
  const competitors = await listCompetitors(biz.id, mode);
  const selected = competitors.find((c) => String(c.id) === sp.c) ?? null;
  let posts = await listCompetitorPosts(biz.id, {
    competitorId: selected?.id,
    mode,
  });
  const total = posts.length;
  posts = sortPosts(inRange(posts, range, from, to), sort, dir);

  const b = await budget();
  const likesReadable = await competitorLikesReadable(mode);
  const blocked =
    mode === "live" && !gates.liveEngagement()
      ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)."
      : null;
  const aiOn = gates.autoQualification();
  const schedule = await competitorPostsSchedule();
  const lastRefreshed = competitors.reduce<string | null>((m, c) => (c.posts_synced_at && (!m || c.posts_synced_at > m) ? c.posts_synced_at : m), null);
  const pageCost = COMPETITOR_PAGE * (X_PRICING.postRead + X_PRICING.mediaRead);
  const addEstimate = `Track reads the account's ${COMPETITOR_PAGE} newest posts: ≤ $${(X_PRICING.userRead + pageCost).toFixed(2)}. Founders who tag their company in their bio join its group.`;
  const loadEstimate = `Reads up to ${COMPETITOR_PAGE} posts: ≤ $${pageCost.toFixed(2)}.`;

  const fwUnit = mode === "live" ? X_PRICING.followerRead : 0;
  const fwAi = scoringAvailableHere(aiOn, mode);
  const brands = await scoringBrandCount();
  const fwDaily = estimateCompetitorFollowers({
    cap: COMPETITOR_FOLLOWERS.capDefault,
    unit: fwUnit,
    ai: fwAi,
    brands,
  });
  const fwStarts = COMPETITOR_FOLLOWERS.startOptions.map((size) => ({
    size,
    cost: estimateCompetitorFollowers({ start: size, cap: size, unit: fwUnit, ai: fwAi, brands }).worst,
  }));
  const fwCheck = {
    typical: fwDaily.typical,
    perMonth: fwDaily.perMonth ?? 0,
    worstByCap: Object.fromEntries(COMPETITOR_FOLLOWERS.capOptions.map((c) => [c, estimateCompetitorFollowers({ cap: c, unit: fwUnit, ai: fwAi, brands }).worst])),
  };
  const fwScopeOk =
    mode !== "live" || hasFollowsScope((await getConnection())?.scopes);

  // New-follower watching for every tracked account, shown as a cell in its row.
  const followerCells: Record<number, CompetitorFollowersProps> = Object.fromEntries(
    await Promise.all(
      competitors.map(async (c) => {
        const fw = await competitorFollowerStatus(c.id, biz.id);
        return [
          c.id,
          {
            competitorId: c.id,
            username: c.username,
            followers: c.followers,
            scopeOk: fwScopeOk,
            started: fw.started,
            startedAt: fw.startedAt,
            total: fw.total,
            newThisWeek: fw.newThisWeek,
            newQualifiedThisWeek: fw.newQualifiedThisWeek,
            daily: fw.daily,
            cap: fw.cap,
            capOptions: [...COMPETITOR_FOLLOWERS.capOptions],
            nextAt: fw.nextAt,
            lastAt: fw.lastAt,
            lastNote: fw.lastNote,
            aiOn: fw.aiOn,
            running: fw.running,
            runDone: fw.runDone,
            runError: fw.runError,
            remaining: b.remaining,
            live: mode === "live",
            starts: fwStarts,
            check: fwCheck,
          } satisfies CompetitorFollowersProps,
        ] as const;
      }),
    ),
  );

  const suggestions = await listSuggestions(biz.id, mode);
  const findNote = competitorFinderOn()
    ? `Claude finds rivals from your website and X profile, then checks each account on X. ${mode === "live" ? `≤ $${(await competitorEstimate()).toFixed(2)}.` : "Synthetic mode: not billed."}`
    : null;
  const suggestBlock = (
    <CompetitorSuggestions
      suggestions={suggestions}
      findNote={findNote}
      lookupNote={
        mode === "live"
          ? `Looks the account up on X: ≤ $${X_PRICING.userRead.toFixed(2)}. Nothing is tracked until you press Track.`
          : "Synthetic mode: no X API calls are made."
      }
    />
  );
  const hasOpen = suggestions.some((s) => !s.tracked);

  const groups = new Map<string, typeof competitors>();
  for (const c of competitors) {
    const k = c.company?.trim() || c.name || c.username;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }

  const tip =
    "Scan high-signal posts: ones with plenty of replies and quotes from the last 7 days. Those show what people think and are where buyers surface. Replies older than 7 days can't be read" +
    (likesReadable === false
      ? ", and so far X hasn't shared who liked other accounts' posts, so likes aren't counted in estimates."
      : likesReadable === true
        ? "."
        : ". X may not share who liked another account's post; an empty list costs nothing.");

  return (
    <div className="pb-10">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-card px-5 py-3 md:px-6">
        <h1 className="text-[17px] font-semibold">Competitors</h1>
        {competitors.length > 0 && (
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {competitors.length} tracked
          </span>
        )}
        <span
          className="inline-flex cursor-help text-muted-foreground"
          title={`Track brands and founders in your space, then scan who engages with their posts. Everyone found is sorted by fit for ${biz.name} and joins Leads, marked with the account they came from.`}
        >
          <Info className="size-3.5" />
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!hasOpen && suggestBlock}
          <AddCompetitor estimate={addEstimate} live={mode === "live"} />
        </div>
      </header>

      <div className="px-5 pt-4 md:px-6">
        {hasOpen && suggestBlock}

        {competitors.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border bg-card px-6 py-12 text-center">
            <p className="text-sm font-medium">No competitors yet</p>
            <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">
              Add a rival&apos;s brand account and its founders above, or let
              Suggest with AI find them. Founders who tag the brand in their bio
              are grouped with it.
            </p>
          </div>
        ) : (
          <>
            <CompetitorTable
              groups={[...groups].map(([company, items]) => ({
                company,
                items,
              }))}
              selected={selected?.id ?? null}
              loadEstimate={loadEstimate}
              followers={followerCells}
            />


            <div className="mt-6 mb-3 flex flex-wrap items-center gap-x-2 gap-y-2">
              <h2 className="text-[15px] font-semibold">Posts</h2>
              <span className="inline-flex cursor-help text-muted-foreground" data-tip={tip}>
                <Info className="size-3.5" />
              </span>
              <div className="ml-auto">
                <CompetitorPostsBar
                  accounts={competitors.length}
                  cost={competitors.length * pageCost}
                  daily={schedule.daily}
                  nextAt={schedule.nextAt}
                  lastAt={lastRefreshed}
                />
              </div>
            </div>

            <PostsFeed
              competitors
              placeholder="Search competitor posts"
              initialQuery={typeof sp.q === "string" ? sp.q : ""}
              remaining={b.remaining}
              controls={
                <>
                  <AccountFilter accounts={competitors.map((c) => ({ id: c.id, username: c.username }))} value={selected?.id ?? null} />
                  <PostsFilter bare range={range} from={from} to={to} sort={sort} dir={dir} shown={posts.length} total={total} />
                </>
              }
              posts={posts.map((p): TablePost => {
                const est = previewEngagementImport(p, likesReadable);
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
                  author: { username: p.comp_username ?? "competitor", avatarUrl: p.comp_avatar ?? null },
                  highSignal: highSignal(p),
                  fresh: Boolean(p.fresh),
                };
              })}
              emptyText={total === 0 ? "No posts loaded yet. Use Refresh posts to read every account's newest posts." : "No posts in this date range."}
              footer={
                selected && total > 0 ? (
                  <LoadOlderCompetitorPosts
                    competitorId={selected.id}
                    label={`Load ${COMPETITOR_PAGE} older posts from @${selected.username} · ≤ $${pageCost.toFixed(2)}`}
                  />
                ) : null
              }
            />
          </>
        )}
      </div>
    </div>
  );
}
