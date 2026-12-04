"use client";

import { EnrichButton, EnrichmentDetails, EnrichProgress, type EnrichConfig, type EnrichmentView } from "./enrich";
import { useRefreshOnEnrich } from "./enrich-runs";
import { ContactRows } from "./reach";

/** The person page's contact block: company, then Email, LinkedIn and Phone, each found on its own click. */
export function PersonContact({
  p,
  enrichment,
  config,
}: {
  p: { account_id: string; website: string | null; bio: string | null; ai_company: string | null; source: "live" | "synthetic"; protected: number };
  enrichment: string | null;
  config?: EnrichConfig;
}) {
  useRefreshOnEnrich();
  const e = enrichment ? (JSON.parse(enrichment) as EnrichmentView) : null;
  const ok = e && e.status !== "error" ? e : null;
  const canEnrich = config && p.source === "live" && !p.protected;
  return (
    <section className="mt-4 rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">Contact</h2>
        {canEnrich && <EnrichButton ids={[p.account_id]} config={config} label={e?.status === "error" ? "Retry enrich" : e ? "Re-enrich" : "Enrich"} size="icon" />}
      </div>
      <EnrichProgress id={p.account_id} />
      <ContactRows r={p} e={ok} config={config} />
      {ok && (
        <div className="mt-3">
          <EnrichmentDetails e={ok} />
        </div>
      )}
    </section>
  );
}
