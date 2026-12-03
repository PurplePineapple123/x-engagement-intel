import { PageHeader } from "@/components/page-header";
import { BusinessForm } from "@/components/business-form";
import { activeBusiness, listBusinesses } from "@/lib/data";

export default async function BusinessPage() {
  return (
    <div>
      <PageHeader title="Business & ICP" description="The active business decides which classifications and economics you see. Reviews are stored per business." />
      <div className="px-6 py-6">
        <BusinessForm businesses={await listBusinesses()} active={await activeBusiness()} />
      </div>
    </div>
  );
}
