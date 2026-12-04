import { LeadList } from "@/components/lead-list";
import { decodeEntities } from "@/lib/web";
import Link from "next/link";
import { activeBusiness, audience, dataMode, freshConfig, listCompetitorPosts, listPosts, removedSummary } from "@/lib/data";
import { budget } from "@/lib/costs";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";

export default async function AudiencePage({ searchParams }: PageProps<"/audience">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const biz = await activeBusiness();
  const mode = await dataMode();
  const rows = await audience({ businessId: biz.id, mode });
  const removed = await removedSummary(mode);
  const postLabels = Object.fromEntries(
    [...(await listPosts(biz.id, mode)), ...(await listCompetitorPosts(biz.id, { mode }))]
      .filter((p) => p.engagement_fetched_at)
      .map((p) => {
        const t = decodeEntities(p.text);
        return [p.id, `${p.comp_username ? `@${p.comp_username}: ` : ""}“${t.slice(0, 40)}${t.length > 40 ? "…" : ""}”`];
      }),
  );
  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">All leads</h1>
        <p className="mt-1 text-sm text-muted-foreground">Everyone who engaged with a scanned post (yours or a competitor&apos;s) follows you, or newly followed a competitor you track, scored for {biz.name}.</p>
      </div>
      {removed.reengaged > 0 && (
        <Link
          href="/audience/removed"
          className="mb-4 flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-2.5 text-sm text-amber-900 ring-1 ring-amber-200 ring-inset hover:bg-amber-100/70"
        >
          <span className="size-2 rounded-full bg-amber-500" />
          {removed.reengaged} {removed.reengaged === 1 ? "person you removed has" : "people you removed have"} replied or quoted you again.
          <span className="ml-auto font-medium">Review</span>
        </Link>
      )}
      <LeadList
        key={q ?? ""}
        initialQuery={q}
        items={rows}
        postLabels={postLabels}
        fresh={await freshConfig()}
        removedCount={removed.removed}
        enrich={mode === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), emailLookup: emailLookupOn(), emailCost: hunterUsd(), linkedinLookup: linkedinLookupOn(), linkedinCost: pdlUsd(), remaining: (await budget()).remaining } : undefined}
      />
    </div>
  );
}
