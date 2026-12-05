import { LeadList } from "@/components/lead-list";
import { decodeEntities } from "@/lib/web";
import Link from "next/link";
import { activeBusiness, audience, dataMode, freshConfig, listCompetitorPosts, listPosts, removedSummary } from "@/lib/data";
import { budget } from "@/lib/costs";
import { catchUpState } from "@/lib/brands";
import { BrandCatchUp } from "@/components/brand-catch-up";
import { currentUser } from "@/lib/session";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";

export default async function AudiencePage({ searchParams }: PageProps<"/audience">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const biz = await activeBusiness();
  const mode = await dataMode();
  const rows = await audience({ businessId: biz.id, mode });
  const removed = await removedSummary(mode);
  const me = await currentUser();
  const catchUp = me ? await catchUpState(me.id, biz, mode) : null;
  const scanned = [...(await listPosts(biz.id, mode)), ...(await listCompetitorPosts(biz.id, { mode }))].filter((p) => p.engagement_fetched_at);
  const postMeta = Object.fromEntries(
    scanned.map((p) => [
      p.id,
      {
        text: decodeEntities(p.text).slice(0, 220),
        author: p.comp_username ?? me?.username ?? "you",
        avatar: p.competitor_id ? p.comp_avatar : (me?.avatar_url ?? null),
        date: p.created_at,
        competitor: Boolean(p.competitor_id),
      },
    ]),
  );
  const postLabels = Object.fromEntries(
    scanned
      .map((p) => {
        const t = decodeEntities(p.text);
        return [p.id, `${p.comp_username ? `@${p.comp_username}: ` : ""}“${t.slice(0, 40)}${t.length > 40 ? "…" : ""}”`];
      }),
  );
  return (
    <LeadList
      key={q ?? ""}
      heading="Leads"
      clearNewOnLeave
      initialQuery={q}
      intro={
        <>
          {catchUp && <BrandCatchUp state={catchUp} />}
          {removed.reengaged > 0 && (
          <Link
            href="/audience/removed"
            className="mb-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-900 ring-1 ring-amber-200 ring-inset hover:bg-amber-100/70"
          >
            <span className="size-2 rounded-full bg-amber-500" />
            {removed.reengaged} {removed.reengaged === 1 ? "person you archived has" : "people you archived have"} replied or quoted you again.
            <span className="ml-auto font-medium">Review</span>
          </Link>
          )}
        </>
      }
      items={rows}
      postLabels={postLabels}
      postMeta={postMeta}
      fresh={await freshConfig()}
      removedCount={removed.removed}
      enrich={mode === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), emailLookup: emailLookupOn(), emailCost: hunterUsd(), linkedinLookup: linkedinLookupOn(), linkedinCost: pdlUsd(), remaining: (await budget()).remaining } : undefined}
    />
  );
}
