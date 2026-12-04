import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { activeBusiness, dataMode } from "@/lib/data";
import { budget } from "@/lib/costs";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: "Engagement Intelligence",
  description: "Find the people who engaged with your X posts, sorted by fit.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const user = await currentUser();
  // Signed out: only the sign-in page renders (the proxy sends everything else there).
  // The OAuth consent page for AI apps also renders on its own, without the sidebar.
  if (!user || (await headers()).get("x-xei-bare")) {
    return (
      <html lang="en" className="h-full antialiased">
        <body className="min-h-full">{children}</body>
      </html>
    );
  }
  const [mode, b, biz] = await Promise.all([dataMode(), budget(), activeBusiness()]);
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full">
        <Sidebar
          mode={mode}
          businessName={biz.name}
          budget={b}
          user={{ username: user.username, avatar: user.avatar_url, admin: Boolean(user.is_admin), connected: user.connected }}
        />
        <main className="min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
