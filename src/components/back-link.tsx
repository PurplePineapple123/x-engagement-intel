"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

/**
 * Remembers the page before this one (per tab), so a person page's Back returns where the person came from:
 * Followers, a post, All leads. Mounted once in the layout.
 */
const KEY = "xei:nav";

export function NavTracker() {
  const path = usePathname();
  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as { cur?: string; prev?: string };
      if (s.cur !== path) sessionStorage.setItem(KEY, JSON.stringify({ prev: s.cur, cur: path }));
    } catch {
      // No storage: Back falls back to All leads.
    }
  }, [path]);
  return null;
}

function labelFor(path: string) {
  if (path === "/followers") return "Followers";
  if (path.startsWith("/audience/removed")) return "Archived leads";
  if (path.startsWith("/audience")) return "All leads";
  if (path.startsWith("/posts/")) return "Post";
  if (path === "/") return "Posts";
  if (path.startsWith("/business")) return "Business & ICP";
  return "Back";
}

/** Back to the previous page in this tab (keeping its filters and scroll), or All leads when opened fresh. */
export function BackLink() {
  const router = useRouter();
  const [prev, setPrev] = useState<string | null>(null);
  useEffect(() => {
    try {
      const s = JSON.parse(sessionStorage.getItem(KEY) ?? "{}") as { cur?: string; prev?: string };
      // The tracker may not have run yet for this page; whichever entry isn't a person page is where we came from.
      const from = s.cur && !s.cur.startsWith("/people/") ? s.cur : s.prev;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration
      if (from && !from.startsWith("/people/") && window.history.length > 1) setPrev(from);
    } catch {
      // Fall back to All leads.
    }
  }, []);
  const href = prev ?? "/audience";
  return (
    <Link
      href={href}
      onClick={(e) => {
        if (!prev || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        router.back();
      }}
      className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft className="size-4" /> {prev ? labelFor(prev) : "All leads"}
    </Link>
  );
}
