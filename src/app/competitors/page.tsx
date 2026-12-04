import Link from "next/link";
import { Lightbulb } from "lucide-react";
import { LeadResults, PostRowBody } from "@/components/post-row";
import { AnalyzeButton } from "@/components/analyze-button";
import { AddCompetitor, CompetitorGroups, LoadOlderCompetitorPosts } from "@/components/competitors";
import { CompetitorFollowers } from "@/components/competitor-followers";
import { COMPETITOR_FOLLOWERS, competitorFollowerStatus, estimateCompetitorFollowers } from "@/lib/competitor-followers";
import { getConnection } from "@/lib/platforms/x/oauth";
import { hasFollowsScope } from "@/lib/platforms/x/live";
import { CompetitorSuggestions } from "@/components/competitor-picker";
import { competitorEstimate, competitorFinderOn, listSuggestions } from "@/lib/competitor-ai";
import { PostsFilter } from "@/components/posts-filter";
import {
  activeBusiness,
  COMPETITOR_PAGE,
  competitorLikesReadable,
  dataMode,
  listCompetitorPosts,
  listCompetitors,
  previewEngagementImport,
} from "@/lib/data";
import { budget } from "@/lib/costs";
import { gates } from "@/lib/config";
import { estimateScoringCost } from "@/lib/scoring";
import { X_PRICING } from "@/lib/platforms/x/pricing";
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
const DAY = 86_400_000;
const isDay = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

function inRange(posts: PostRow[], range: string, from: string, to: string) {
  const startMs = ["7", "30", "90"].includes(range) ? Date.now() - Number(range) * DAY : from ? Date.parse(`${from}T00:00:00`) : null;
  const endMs = to ? Date.parse(`${to}T23:59:59.999`) : null;
  return posts.filter((p) => {
    const t = Date.parse(p.created_at);
    return (startMs == null || t >= startMs) && (endMs == null || t <= endMs);
  });
}

/** Replies and quotes are the readable, high-intent signals; replies are only reachable for 7 days. */
function highSignal(p: PostRow) {
  const fresh = Date.now() - Date.parse(p.created_at) <= X_PRICING.recentSearchDays * DAY;
  return (fresh ? p.replies : 0) + p.quotes >= 10;
}

/** Live estimates count AI scoring only when it's on; synthetic mode isn't billed. */
const scoringAvailableHere = (aiOn: boolean, mode: string) => aiOn && mode === "live";

export default async function CompetitorsPage(props: PageProps<"/competitors">) {
  const sp = await props.searchParams;
  const range = typeof sp.range === "string" && ["7", "30", "90", "all", "custom"].includes(sp.range) ? sp.range : "all";
  const from = range === "custom" && isDay(sp.from) ? sp.from : "";
  const to = range === "custom" && isDay(sp.to) ? sp.to : "";
  const sort = typeof sp.sort === "string" && sp.sort in SORTERS ? sp.sort : "newest";
  const mode = await dataMode();
  const biz = await activeBusiness();
  const competitors = await listCompetitors(biz.id, mode);
  const selected = competitors.find((c) => String(c.id) === sp.c) ?? null;
  let posts = await listCompetitorPosts(biz.id, { competitorId: selected?.id, mode });
  const total = posts.length;
  posts = inRange(posts, range, from, to).sort(SORTERS[sort]);

  const b = await budget();
  const likesReadable = await competitorLikesReadable(mode);
  const blocked = mode === "live" && !gates.liveEngagement() ? "Live engagement retrieval is off (X_LIVE_ENGAGEMENT)." : null;
  const aiOn = gates.autoQualification();
  const pageCost = COMPETITOR_PAGE * (X_PRICING.postRead + X_PRICING.mediaRead);
  const addEstimate = `Track reads the account's ${COMPETITOR_PAGE} newest posts: ≤ $${(X_PRICING.userRead + pageCost).toFixed(2)}. Founders who tag their company in their bio join its group.`;
  const loadEstimate = `Reads up to ${COMPETITOR_PAGE} posts: ≤ $${pageCost.toFixed(2)}.`;

  // New followers of the selected account: status and costs, shown before anything is read.
  const fw = selected ? await competitorFollowerStatus(selected.id, biz.id) : null;
  const fwUnit = mode === "live" ? X_PRICING.followerRead : 0;
  const fwAi = scoringAvailableHere(aiOn, mode);
  const fwDaily = estimateCompetitorFollowers({ cap: COMPETITOR_FOLLOWERS.capDefault, unit: fwUnit, ai: fwAi });
  const fwScopeOk = mode !== "live" || hasFollowsScope((await getConnection())?.scopes);

  const suggestions = await listSuggestions(biz.id, mode);
  const findNote = competitorFinderOn()
    ? `Claude finds rivals from your website and X profile, then checks each account on X. ${mode === "live" ? `≤ $${(await competitorEstimate()).toFixed(2)}.` : "Synthetic mode: not billed."}`
    : null;
  const suggestBlock = (
    <CompetitorSuggestions
      suggestions={suggestions}
      findNote={findNote}
      lookupNote={mode === "live" ? `Looks the account up on X: ≤ $${X_PRICING.userRead.toFixed(2)}. Nothing is tracked until you press Track.` : "Synthetic mode: no X API calls are made."}
    />
  );
  const hasOpen = suggestions.some((s) => !s.tracked);

  const groups = new Map<string, typeof competitors>();
  for (const c of competitors) {
    const k = c.company?.trim() || c.name || c.username;
    groups.set(k, [...(groups.get(k) ?? []), c]);
  }

  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Competitors</h1>
          <p className="mt-1 max-w-xl text-sm text-muted-foreground">
            Track brands and founders in your space, then scan who engages with their posts. Everyone found is sorted by fit for {biz.name} and
            joins All leads, marked with the account they came from.
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-3">
          {!hasOpen && suggestBlock}
          <AddCompetitor estimate={addEstimate} live={mode === "live"} />
        </div>
      </div>
      {hasOpen && suggestBlock}

      {competitors.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <p className="text-sm font-medium">No competitors yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            Search for a competitor&apos;s brand account and its founders. Founders who tag the brand in their bio are grouped with it; click a group&apos;s name to rename it or merge groups.
          </p>
        </div>
      ) : (
        <>
          <CompetitorGroups groups={[...groups].map(([company, items]) => ({ company, items }))} selected={selected?.id ?? null} loadEstimate={loadEstimate} />

          <p className="mb-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
            <Lightbulb className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Scan high-signal posts: ones with plenty of replies and quotes from the last 7 days. Those show what people think and are where buyers
              surface. Replies older than 7 days can&apos;t be read
              {likesReadable === false
                ? ", and so far X hasn't shared who liked other accounts' posts, so likes aren't counted in estimates."
                : likesReadable === true
                  ? "."
                  : ". X may not share who liked another account's post; an empty list costs nothing."}
            </span>
          </p>

          {selected && fw && (
            <CompetitorFollowers
              key={selected.id}
              competitorId={selected.id}
              username={selected.username}
              followers={selected.followers}
              scopeOk={fwScopeOk}
              started={fw.started}
              startedAt={fw.startedAt}
              total={fw.total}
              newThisWeek={fw.newThisWeek}
              newQualifiedThisWeek={fw.newQualifiedThisWeek}
              daily={fw.daily}
              cap={fw.cap}
              capOptions={[...COMPETITOR_FOLLOWERS.capOptions]}
              nextAt={fw.nextAt}
              lastAt={fw.lastAt}
              lastNote={fw.lastNote}
              aiOn={fw.aiOn}
              running={fw.running}
              runDone={fw.runDone}
              runError={fw.runError}
              remaining={b.remaining}
              live={mode === "live"}
              starts={COMPETITOR_FOLLOWERS.startOptions.map((size) => ({ size, cost: estimateCompetitorFollowers({ start: size, cap: size, unit: fwUnit, ai: fwAi }).worst }))}
              check={{
                typical: fwDaily.typical,
                perMonth: fwDaily.perMonth ?? 0,
                worstByCap: Object.fromEntries(
                  COMPETITOR_FOLLOWERS.capOptions.map((c) => [c, estimateCompetitorFollowers({ cap: c, unit: fwUnit, ai: fwAi }).worst]),
                ),
              }}
            />
          )}

          <PostsFilter range={range} from={from} to={to} sort={sort} shown={posts.length} total={total} />

          <ul className="overflow-hidden rounded-xl border border-border bg-card">
            {posts.length > 0 && (
              <li className="hidden items-center gap-4 border-b border-border bg-muted/40 px-4 py-2 text-[11px] font-medium uppercase tracking-wide text-muted-foreground md:flex">
                <span className="flex-1">Competitor post</span>
                <span className="w-40">Leads found</span>
                <span className="w-[148px]" />
              </li>
            )}
            {posts.map((p) => {
              const est = previewEngagementImport(p, likesReadable);
              const people = est.lines.reduce((n, l) => n + l.userReads, 0);
              const href = `/posts/${encodeURIComponent(p.id)}`;
              return (
                <li key={p.id} className="group relative flex items-center gap-4 border-b border-border px-4 py-2.5 transition-colors last:border-b-0 hover:bg-muted/50">
                  <Link href={href} className="absolute inset-0 z-0" aria-label="Open post" />
                  <PostRowBody
                    post={p}
                    author={{ username: p.comp_username ?? "competitor", avatarUrl: p.comp_avatar }}
                    extra={
                      highSignal(p) && !p.engagement_fetched_at ? (
                        <span
                          className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200"
                          title="Plenty of readable replies and quotes: a good post to scan"
                        >
                          High signal
                        </span>
                      ) : null
                    }
                  />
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
                {total === 0 ? "No posts loaded yet. Use the refresh icon on an account to load its newest posts." : "No posts in this date range."}
              </li>
            )}
          </ul>
          {selected && total > 0 && (
            <div className="mt-4 flex justify-center">
              <LoadOlderCompetitorPosts competitorId={selected.id} label={`Load ${COMPETITOR_PAGE} older posts from @${selected.username} · ≤ $${pageCost.toFixed(2)}`} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
