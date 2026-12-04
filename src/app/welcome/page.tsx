import { redirect } from "next/navigation";
import { Onboarding } from "@/components/onboarding";
import { activeBusiness, dataMode, listPosts } from "@/lib/data";
import { budget } from "@/lib/costs";
import { aiAvailable, draftEstimate, nameFromWebsite, suggestFirstPosts, syncEstimate, FIRST_SYNC } from "@/lib/onboarding";
import { fieldsOf } from "@/lib/icp-ai";
import { competitorEstimate, competitorFinderOn, listSuggestions } from "@/lib/competitor-ai";
import { X_PRICING } from "@/lib/platforms/x/pricing";
import { requireUser } from "@/lib/session";

/** Guided first run for a new account. Renders without the sidebar (see proxy.ts). */
export default async function WelcomePage(props: PageProps<"/welcome">) {
  const user = await requireUser();
  const sp = await props.searchParams;
  // Already set up: nothing to do here unless they came back on purpose (?again=1).
  if (user.onboarded_at && sp.again !== "1") redirect("/");
  const biz = await activeBusiness();
  const mode = await dataMode();
  const website = biz.website ?? user.x_website ?? "";
  const placeholderName = biz.name === "My business";
  const hasPosts = (await listPosts(biz.id, mode)).length > 0;
  return (
    <Onboarding
      user={{ name: user.name, username: user.username, avatarUrl: user.avatar_url }}
      initial={{
        name: placeholderName ? (nameFromWebsite(website) ?? "") : biz.name,
        website,
        websiteFromX: !biz.website && Boolean(user.x_website),
        fields: fieldsOf(biz),
      }}
      aiOn={aiAvailable()}
      live={mode === "live"}
      draftUsd={draftEstimate()}
      syncUsd={await syncEstimate()}
      syncCount={FIRST_SYNC}
      remaining={(await budget()).remaining}
      existing={hasPosts ? await suggestFirstPosts() : null}
      compUsd={competitorFinderOn() ? await competitorEstimate() : null}
      lookupUsd={X_PRICING.userRead}
      suggestions={await listSuggestions(biz.id, mode)}
    />
  );
}
