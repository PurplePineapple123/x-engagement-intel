import { LeadList } from "@/components/lead-list";
import { ResurfaceToggle } from "@/components/remove-lead";
import { decodeEntities } from "@/lib/web";
import { activeBusiness, audience, dataMode, listPosts, removedSummary } from "@/lib/data";

/** Leads you removed: hidden from every list and skipped on rescans until restored. */
export default async function RemovedLeadsPage() {
  const biz = await activeBusiness();
  const mode = await dataMode();
  const rows = await audience({ businessId: biz.id, mode, removed: "only" });
  const summary = await removedSummary(mode);
  const postLabels = Object.fromEntries(
    (await listPosts(biz.id, mode))
      .filter((p) => p.engagement_fetched_at)
      .map((p) => {
        const t = decodeEntities(p.text);
        return [p.id, `“${t.slice(0, 40)}${t.length > 40 ? "…" : ""}”`];
      }),
  );
  return (
    <LeadList
      items={rows}
      postLabels={postLabels}
      view="removed"
      heading="Leads"
      intro={
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2 text-[13px] text-muted-foreground">
          <span>Removed people stay out of your lists, rescans and AI scoring. Restore anyone to put them back as they were.</span>
          <div className="ml-auto">
            <ResurfaceToggle on={summary.resurface} />
          </div>
        </div>
      }
    />
  );
}
