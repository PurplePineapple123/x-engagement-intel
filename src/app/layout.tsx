import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { Inter } from "next/font/google";
import { AppShell } from "@/components/sidebar";
import { NavTracker } from "@/components/back-link";
import { activeBusiness, dataMode, leadsSeenAt, newLeadCount } from "@/lib/data";
import { brandSummaries } from "@/lib/brands";
import { budget } from "@/lib/costs";
import { currentUser } from "@/lib/session";
import { followerRun } from "@/lib/followers";
import { env } from "@/lib/config";
import { X_PRICING } from "@/lib/platforms/x/pricing";

const description = "See who liked, replied, reposted and quoted your posts, and which of them could actually buy from you.";
const siteUrl = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "Engagement Intel: find customers in your X posts",
  description,
  openGraph: { type: "website", siteName: "Engagement Intel", title: "Find customers in your X posts", description },
  twitter: { card: "summary_large_image", title: "Find customers in your X posts", description },
};

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await currentUser();
  // Signed out: only the sign-in page renders (the proxy sends everything else there).
  // The OAuth consent page for AI apps also renders on its own, without the sidebar.
  if (!user || (await headers()).get("x-xei-bare")) {
    return (
      <html lang="en" className={`h-full antialiased ${inter.variable}`}>
        <body className="min-h-full">{children}</body>
      </html>
    );
  }
  const [mode, b, biz, run, seen] = await Promise.all([dataMode(), budget(), activeBusiness(), followerRun(user.id), leadsSeenAt()]);
  const [newLeads, brands] = await Promise.all([newLeadCount(seen, mode, biz.id), brandSummaries(user.id, mode)]);
  const checkCost = (env.appOwner() && user.is_admin ? X_PRICING.ownedRead : X_PRICING.postRead) + X_PRICING.mediaRead;
  return (
    <html lang="en" className={`h-full antialiased ${inter.variable}`}>
      <body className="min-h-full">
        <AppShell
          mode={mode}
          businessName={biz.name}
          brands={brands}
          budget={b}
          newLeads={newLeads}
          followerRun={run}
          checkCost={checkCost}
          user={{ username: user.username, avatar: user.avatar_url, admin: Boolean(user.is_admin), connected: user.connected }}
        >
          {children}
        </AppShell>
        <NavTracker />
      </body>
    </html>
  );
}
