import type { Metadata } from "next";
import "./globals.css";
import { Sidebar } from "@/components/sidebar";
import { activeBusiness, dataMode } from "@/lib/data";
import { budget } from "@/lib/costs";
import { getConnection } from "@/lib/platforms/x/oauth";

export const metadata: Metadata = {
  title: "Engagement Intelligence",
  description: "Internal tool: turn post engagement into reviewed business relationships.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [mode, b, biz, conn] = await Promise.all([dataMode(), budget(), activeBusiness(), getConnection()]);
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full">
        <Sidebar
          mode={mode}
          businessName={biz.name}
          budget={b}
          connection={conn ? { username: conn.username, avatar: conn.avatar_url } : null}
        />
        <main className="min-w-0 flex-1">{children}</main>
      </body>
    </html>
  );
}
