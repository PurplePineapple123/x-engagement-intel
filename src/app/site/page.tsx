import type { Metadata } from "next";
import { Site } from "@/components/site/site";

/** Preview of the dashboard-styled public homepage. Not linked anywhere; "/" still shows the live landing page. */
export const metadata: Metadata = { title: "Engagement Intel: find customers in your X posts", robots: { index: false } };

export default async function SitePreview(props: PageProps<"/site">) {
  const b = (await props.searchParams).brand;
  return <Site brand={b === "indigo" || b === "ink" ? b : "blue"} />;
}
