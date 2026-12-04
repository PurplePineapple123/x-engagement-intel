import { PageHeader } from "@/components/page-header";
import { BusinessForm, type IcpStats } from "@/components/business-form";
import { activeBusiness, listBusinesses } from "@/lib/data";
import { icpStats } from "@/lib/scoring";
import { requireUser } from "@/lib/session";
import { gates } from "@/lib/config";
import { demoAiOn } from "@/lib/demo-ai";

export default async function BusinessPage() {
  const user = await requireUser();
  const businesses = await listBusinesses();
  const stats: Record<number, IcpStats> = {};
  for (const b of businesses) stats[b.id] = await icpStats(b.id, user.id);
  return (
    <div>
      <PageHeader title="Business & ICP" description="The active business decides which classifications and economics you see. Reviews are stored per business." />
      <div className="px-6 py-5">
        <BusinessForm businesses={businesses} active={await activeBusiness()} stats={stats} aiOn={gates.autoQualification() || demoAiOn()} />
      </div>
    </div>
  );
}
