import { PageHeader } from "@/components/page-header";
import { AudienceTable } from "@/components/audience-table";
import { activeBusiness, audience, dataMode, listPosts } from "@/lib/data";

export default async function AudiencePage() {
  const biz = await activeBusiness();
  const mode = await dataMode();
  const rows = await audience({ businessId: biz.id, mode });
  const postLabels = Object.fromEntries((await listPosts(biz.id, mode)).map((p) => [p.id, p.text.slice(0, 40) + (p.text.length > 40 ? "…" : "")]));
  return (
    <div>
      <PageHeader
        title="Audience"
        description={`Every account that engaged with an analysed post, deduplicated. Classifications are manual and specific to ${biz.name}.`}
      />
      <div className="px-6 py-4">
        <AudienceTable items={rows} postLabels={postLabels} showSource={false} />
      </div>
    </div>
  );
}
