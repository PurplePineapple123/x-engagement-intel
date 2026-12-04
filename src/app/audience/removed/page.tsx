import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
    <div className="mx-auto max-w-6xl px-8 py-6">
      <Link href="/audience" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All leads
      </Link>
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <div>
          <h1 className="text-xl font-semibold">Removed leads</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Hidden from your posts and All leads, kept out of rescans and AI scoring. Restore anyone to put them back as they were.
          </p>
        </div>
        <div className="ml-auto">
          <ResurfaceToggle on={summary.resurface} />
        </div>
      </div>
      <LeadList items={rows} postLabels={postLabels} view="removed" />
    </div>
  );
}
