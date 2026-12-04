import { LeadList } from "@/components/lead-list";
import { activeBusiness, audience, dataMode, listPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { enrichmentReady, estimateEnrichment } from "@/lib/enrichment";

export default async function AudiencePage() {
  const biz = await activeBusiness();
  const mode = await dataMode();
  const rows = await audience({ businessId: biz.id, mode });
  const postLabels = Object.fromEntries((await listPosts(biz.id, mode)).map((p) => [p.id, `“${p.text.slice(0, 40)}${p.text.length > 40 ? "…" : ""}”`]));
  return (
    <div className="mx-auto max-w-6xl px-8 py-6">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">All leads</h1>
        <p className="mt-1 text-sm text-muted-foreground">Everyone who engaged with a scanned post, across all posts, scored for {biz.name}.</p>
      </div>
      <LeadList
        items={rows}
        postLabels={postLabels}
        enrich={mode === "live" ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), remaining: (await budget()).remaining } : undefined}
      />
    </div>
  );
}
