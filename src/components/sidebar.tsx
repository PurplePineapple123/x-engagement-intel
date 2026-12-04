"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  BarChart3,
  Bot,
  Building2,
  Crosshair,
  FileText,
  Loader2,
  LogOut,
  Menu,
  Plug,
  ShieldCheck,
  UserCheck,
  Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar } from "./avatar";
import { CheckPostButton } from "./check-post";
import { runLabel, useFollowerRun } from "./follower-run";
import type { FollowerRun } from "@/lib/followers";

const NAV = [
  { href: "/", label: "Posts", icon: FileText },
  { href: "/audience", label: "All leads", icon: Users },
  { href: "/competitors", label: "Competitors", icon: Crosshair },
  { href: "/followers", label: "Followers", icon: UserCheck },
  { href: "/economics", label: "Economics", icon: BarChart3 },
  { href: "/business", label: "Business & ICP", icon: Building2 },
  { href: "/ai", label: "AI tools", icon: Bot },
  { href: "/connect", label: "Connection & compliance", icon: Plug },
];

export function Sidebar(props: {
  mode: "live" | "synthetic";
  businessName: string;
  budget: { limit: number; spent: number; remaining: number };
  /** People found since the last "Mark all seen", minus Not a fit (shown on All leads). */
  newLeads?: number;
  user: {
    username: string;
    avatar: string | null;
    admin: boolean;
    connected: boolean;
  };
  followerRun?: FollowerRun;
  /** Worst-case X cost of reading one post by URL (the post plus its image). */
  checkCost: number;
}) {
  const { run } = useFollowerRun(props.followerRun);
  const nav = props.user.admin
    ? [...NAV, { href: "/users", label: "Users (admin)", icon: ShieldCheck }]
    : NAV;
  const path = usePathname();
  const pct = Math.min(100, (props.budget.spent / props.budget.limit) * 100);
  // Phones: the sidebar becomes a drawer behind a menu button in a slim top bar.
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <header className="sticky top-0 z-30 flex h-12 items-center gap-2 border-b border-border bg-sidebar px-2 md:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Menu className="size-5" />
        </button>
        <div className="min-w-0 flex-1 truncate text-sm font-semibold">
          Engagement Intel
        </div>
        {props.newLeads ? (
          <Link
            href="/audience"
            className="rounded-full bg-sky-600 px-2 text-[11px] leading-5 font-medium text-white tabular-nums"
          >
            {props.newLeads > 99 ? "99+" : props.newLeads} new
          </Link>
        ) : null}
      </header>
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/30 md:hidden"
          onClick={close}
          aria-hidden
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex h-dvh w-64 shrink-0 flex-col border-r border-border bg-sidebar px-3 py-4 transition-transform md:sticky md:top-0 md:z-auto md:h-screen md:w-56 md:translate-x-0 md:transition-none",
          open ? "translate-x-0 shadow-xl" : "-translate-x-full",
        )}
        onClick={(e) => {
          // Following a link (or opening Check a post) closes the drawer on phones.
          if ((e.target as HTMLElement).closest("a,button")) close();
        }}
      >
        <div className="px-2 pb-3">
          <div className="text-sm font-semibold">Engagement Intel</div>
          <div className="text-xs text-muted-foreground">
            {props.businessName}
          </div>
        </div>
        <div className="pb-3">
          <CheckPostButton mode={props.mode} cost={props.checkCost} />
        </div>
        <nav className="flex flex-col gap-0.5">
          {nav.map(({ href, label, icon: Icon }) => {
            // Competitor posts open on /posts/cx:… and belong to the Competitors section.
            const compPost = /^\/posts\/cx(:|%3A)/i.test(path);
            const active =
              href === "/"
                ? path === "/" || (path.startsWith("/posts") && !compPost)
                : path.startsWith(href) ||
                  (href === "/audience" && path.startsWith("/people")) ||
                  (href === "/competitors" && compPost);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
                  active && "bg-accent font-medium text-foreground",
                )}
              >
                <Icon className="size-4" />
                {label}
                {href === "/audience" && props.newLeads ? (
                  <span
                    className="ml-auto rounded-full bg-sky-600 px-1.5 text-[11px] leading-[18px] font-medium text-white tabular-nums"
                    title={`${props.newLeads} new leads (not counting Not a fit) since you last marked them seen`}
                  >
                    {props.newLeads > 99 ? "99+" : props.newLeads}
                  </span>
                ) : null}
                {href === "/followers" && run.running && (
                  <span className="ml-auto" title={`${runLabel(run)}…`}>
                    <Loader2 className="size-3.5 animate-spin" />
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto flex flex-col gap-3 px-2 text-xs">
          <div
            className={cn(
              "rounded-md px-2 py-1.5 font-medium",
              props.mode === "live"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-400",
            )}
          >
            {props.mode === "live" ? "Live X data" : "Synthetic data"}
          </div>
          <div>
            <div className="mb-1 flex justify-between text-muted-foreground">
              <span>Your live spend</span>
              <span>
                ${props.budget.spent.toFixed(2)} / $
                {props.budget.limit.toFixed(0)}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-muted">
              <div
                className={cn(
                  "h-1.5 rounded-full",
                  pct > 80 ? "bg-rose-500" : "bg-foreground/70",
                )}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Avatar
              src={props.user.avatar}
              name={props.user.username}
              size={20}
            />
            <span className="truncate">@{props.user.username}</span>
            <form action="/api/auth/logout" method="post" className="ml-auto">
              <button
                type="submit"
                title="Sign out"
                className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <LogOut className="size-3.5" />
              </button>
            </form>
          </div>
          {!props.user.connected && (
            <Link
              href="/connect"
              className="text-muted-foreground hover:text-foreground"
            >
              X tokens removed. Reconnect →
            </Link>
          )}
        </div>
      </aside>
    </>
  );
}
