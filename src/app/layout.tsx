import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { NavTracker } from "@/components/back-link";
import { activeBusiness, dataMode } from "@/lib/data";
import { budget } from "@/lib/costs";
import { currentUser } from "@/lib/session";
import { followerRun } from "@/lib/followers";

export const metadata: Metadata = {
  title: "Engagement Intelligence",
  description: "Find the people who engaged with your X posts, sorted by fit.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await currentUser();
  // Signed out: only the sign-in page renders (the proxy sends everything else there).
  if (!user) {
    return (
      <html lang="en" className="h-full antialiased">
        <body className="min-h-full">{children}</body>
      </html>
    );
  }
  const [mode, b, biz, run] = await Promise.all([dataMode(), budget(), activeBusiness(), followerRun(user.id)]);
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full">
        <Sidebar
          mode={mode}
          businessName={biz.name}
          budget={b}
          followerRun={run}
          user={{ username: user.username, avatar: user.avatar_url, admin: Boolean(user.is_admin), connected: user.connected }}
        />
        <NavTracker />
        <main className="min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
