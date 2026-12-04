import { LeadList } from "@/components/lead-list";
import { FollowerPanel } from "@/components/follower-panel";
import { activeBusiness, audience } from "@/lib/data";
import { budget } from "@/lib/costs";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";
import { estimateFollowerCheck, followerStatus, FOLLOWERS } from "@/lib/followers";
import { estimateScoringCost } from "@/lib/scoring";

/** Your followers as leads: new follows are a warm signal, scored like engagers. */
export default async function FollowersPage() {
  const biz = await activeBusiness();
  const st = await followerStatus(biz.id);
  const rows = st.started ? await audience({ businessId: biz.id, mode: st.mode, followersOnly: true }) : [];
  const b = await budget();
  const est = (first: boolean, limit = 0) => estimateFollowerCheck({ first, limit, unit: st.unit, ai: st.aiOn });
  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-4">
        <h1 className="text-xl font-semibold">Followers</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          People who follow you, scored for {biz.name}. A new follow is a warm signal: they chose to keep seeing your posts.
        </p>
      </div>
      <div className="mb-5">
        <FollowerPanel
          mode={st.mode}
          scopeOk={st.scopeOk}
          started={st.started}
          startedAt={st.startedAt}
          total={st.total}
          newThisWeek={st.newThisWeek}
          newQualifiedThisWeek={st.newQualifiedThisWeek}
          daily={st.daily}
          nextAt={st.nextAt}
          lastAt={st.lastAt}
          lastNote={st.lastNote}
          unscored={st.unscored}
          aiOn={st.aiOn}
          run={st.run}
          remaining={b.remaining}
          firstRun={FOLLOWERS.firstRunOptions.map((size) => {
            const e = est(true, size);
            return { size, cost: e.worst, x: e.x, ai: e.ai };
          })}
          check={est(false)}
          scoreCost={st.aiOn ? estimateScoringCost(st.unscored) : 0}
        />
      </div>
      {st.started && (
        <LeadList
          items={rows}
          initialSort="followed"
          enrich={st.mode === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), emailLookup: emailLookupOn(), emailCost: hunterUsd(), linkedinLookup: linkedinLookupOn(), linkedinCost: pdlUsd(), remaining: b.remaining } : undefined}
        />
      )}
    </div>
  );
}
