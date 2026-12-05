"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Crosshair, FileText, Loader2, LogOut, Menu, Search, Settings, UserCheck, Users, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar } from "./avatar";
import { CheckPostButton } from "./check-post";
import { runLabel, useFollowerRun } from "./follower-run";
import { Popover } from "./ui/popover";
import { FastTooltips } from "./ui/tooltips";
import type { FollowerRun } from "@/lib/followers";
import type { BrandSummary } from "@/lib/brands";
import { BrandSwitcher } from "./brand-switcher";

type ShellProps = {
  mode: "live" | "synthetic";
  businessName: string;
  /** Every business, for the brand switcher in the top bar. */
  brands: BrandSummary[];
  budget: { limit: number; spent: number; remaining: number };
  /** People found since the last "Mark all seen", minus Not a fit (shown on Leads). */
  newLeads?: number;
  user: { username: string; avatar: string | null; admin: boolean; connected: boolean };
  followerRun?: FollowerRun;
  /** Worst-case X cost of reading one post by URL (the post plus its image). */
  checkCost: number;
  children: React.ReactNode;
};

/** Pages that live under the gear: one Settings area with tabs. */
export const SETTINGS = [
  { href: "/business", label: "ICP & business" },
  { href: "/economics", label: "Usage & costs" },
  { href: "/connect", label: "Connections" },
  { href: "/ai", label: "AI tools" },
  { href: "/users", label: "Users", admin: true },
];

const NAV = [
  { key: "leads", href: "/audience", label: "Leads", icon: Users },
  { key: "posts", href: "/", label: "Your posts", icon: FileText },
  { key: "competitors", href: "/competitors", label: "Competitors", icon: Crosshair },
  { key: "followers", href: "/followers", label: "Followers", icon: UserCheck },
] as const;

/** Which rail item a path belongs to. Competitor posts open on /posts/cx:… and belong to Competitors. */
function section(path: string): string {
  if (/^\/posts\/cx(:|%3A)/i.test(path) || path.startsWith("/competitors")) return "competitors";
  if (path === "/" || path.startsWith("/posts")) return "posts";
  if (path.startsWith("/audience") || path.startsWith("/people")) return "leads";
  if (path.startsWith("/followers")) return "followers";
  if (SETTINGS.some((s) => path.startsWith(s.href)) || path.startsWith("/team")) return "settings";
  return "";
}

/**
 * The signed-in app frame: a thin icon rail on the left, a top bar with search, budget and
 * Check a post, and the page beside them. Phones get a menu button and a drawer with labels.
 */
export function AppShell(props: ShellProps) {
  const { run } = useFollowerRun(props.followerRun);
  const path = usePathname();
  const here = section(path);
  const [drawer, setDrawer] = useState(false);
  const badge = props.newLeads ? (props.newLeads > 99 ? "99+" : String(props.newLeads)) : null;
  const settings = SETTINGS.filter((s) => !s.admin || props.user.admin);

  return (
    <div className="flex min-h-dvh">
      {/* Desktop rail */}
      <aside className="sticky top-0 z-30 hidden h-dvh w-14 shrink-0 flex-col items-center gap-1 border-r border-border bg-[#fafbfc] py-3 md:flex">
        <Link href="/audience" className="mb-3 grid size-8 place-items-center rounded-lg bg-primary text-[13px] font-bold text-primary-foreground" title="Engagement Intel">
          E
        </Link>
        {NAV.map(({ key, href, label, icon: Icon }) => (
          <RailLink key={key} href={href} label={label} active={here === key}>
            <Icon className="size-[18px]" />
            {key === "leads" && badge && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-sky-600 px-1 text-[9.5px] leading-4 font-semibold text-white tabular-nums">{badge}</span>
            )}
            {key === "followers" && run.running && <Loader2 className="absolute -right-0.5 -bottom-0.5 size-3 animate-spin rounded-full bg-white text-sky-600" aria-label={`${runLabel(run)}…`} />}
          </RailLink>
        ))}
        <div className="flex-1" />
        <RailLink href="/business" label="Settings" active={here === "settings"}>
          <Settings className="size-[18px]" />
        </RailLink>
        <AccountMenu user={props.user} businessName={props.businessName} />
      </aside>

      {/* Phone drawer */}
      {drawer && <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={() => setDrawer(false)} aria-hidden />}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-64 flex-col gap-0.5 border-r border-border bg-white px-3 py-4 transition-transform md:hidden",
          drawer ? "translate-x-0 shadow-xl" : "-translate-x-full",
        )}
        onClick={(e) => (e.target as HTMLElement).closest("a,button") && setDrawer(false)}
      >
        <div className="px-2 pb-3">
          <div className="text-sm font-semibold">Engagement Intel</div>
          <div className="text-xs text-muted-foreground">{props.businessName}</div>
        </div>
        {NAV.map(({ key, href, label, icon: Icon }) => (
          <DrawerLink key={key} href={href} active={here === key}>
            <Icon className="size-4" />
            {label}
            {key === "leads" && badge && <span className="ml-auto text-xs font-semibold text-sky-700 tabular-nums">{badge} new</span>}
          </DrawerLink>
        ))}
        <div className="px-2 pt-4 pb-1 text-xs text-muted-foreground">Settings</div>
        {settings.map((s) => (
          <DrawerLink key={s.href} href={s.href} active={path.startsWith(s.href)}>
            {s.label}
          </DrawerLink>
        ))}
        <div className="mt-auto flex items-center gap-2 px-2 text-xs">
          <Avatar src={props.user.avatar} name={props.user.username} size={20} />
          <span className="truncate">@{props.user.username}</span>
          <form action="/api/auth/logout" method="post" className="ml-auto">
            <button type="submit" title="Sign out" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
              <LogOut className="size-3.5" />
            </button>
          </form>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b border-border bg-white/95 px-3 backdrop-blur md:px-4">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open menu" className="rounded-md p-2 text-muted-foreground hover:bg-accent hover:text-foreground md:hidden">
            <Menu className="size-5" />
          </button>
          {badge && (
            <Link href="/audience" className="rounded-full bg-sky-600 px-2 text-[11px] leading-5 font-medium text-white tabular-nums md:hidden">
              {badge} new
            </Link>
          )}
          <BrandSwitcher brands={props.brands} />
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-2">
            {props.mode === "synthetic" && (
              <span className="hidden h-8 items-center rounded-lg border border-border px-2.5 text-xs text-muted-foreground sm:inline-flex" title="No X API calls are made; costs are simulated.">
                Sample data
              </span>
            )}
            <BudgetPill budget={props.budget} />
            <div className="w-[132px]">
              <CheckPostButton mode={props.mode} cost={props.checkCost} compact />
            </div>
          </div>
        </header>
        {!props.user.connected && (
          <Link href="/connect" className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 hover:bg-amber-100/70">
            Your X sign-in was removed. Reconnect to keep syncing.
          </Link>
        )}
        {here === "settings" && <SettingsTabs items={settings} path={path} />}
        <main className="min-w-0 flex-1">{props.children}</main>
        <FastTooltips />
      </div>
    </div>
  );
}

function RailLink({ href, label, active, children }: { href: string; label: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className={cn(
        "group relative grid size-9 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-black/[0.04] hover:text-foreground",
        // Selected is neutral (like X): a gray fill and a dark icon. Blue is kept for the count badges.
        active && "bg-black/[0.07] text-foreground hover:bg-black/[0.07] hover:text-foreground",
      )}
    >
      {children}
      <span className="pointer-events-none absolute top-1/2 left-full z-50 ml-2 -translate-y-1/2 rounded-md bg-foreground px-2 py-1 text-xs font-medium whitespace-nowrap text-background opacity-0 shadow transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        {label}
      </span>
    </Link>
  );
}

function DrawerLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className={cn(
        "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-accent hover:text-foreground",
        active && "bg-accent font-medium text-foreground",
      )}
    >
      {children}
    </Link>
  );
}

function SettingsTabs({ items, path }: { items: { href: string; label: string }[]; path: string }) {
  return (
    <div className="border-b border-border bg-white px-6 pt-4">
      <h1 className="text-lg font-semibold">Settings</h1>
      <nav className="mt-2 -mb-px flex gap-5 overflow-x-auto text-[13px]">
        {items.map((s) => {
          const on = path.startsWith(s.href) || (s.href === "/users" && path.startsWith("/team"));
          return (
            <Link
              key={s.href}
              href={s.href}
              className={cn("border-b-2 border-transparent py-2 whitespace-nowrap text-muted-foreground hover:text-foreground", on && "border-foreground font-medium text-foreground")}
            >
              {s.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

/** Search from anywhere: opens Leads filtered to the text. ⌘K or / focuses it. */
/** Pages with their own lead table search: the top bar search would be a second box doing the same thing. */
const hasListSearch = (path: string) => path === "/" || path === "/competitors" || path === "/audience" || path.startsWith("/audience/") || path.startsWith("/posts/") || path === "/followers";

function GlobalSearch() {
  const router = useRouter();
  const path = usePathname();
  const local = hasListSearch(path);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable=true]");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        // On a list page, ⌘K goes to that list's own search box.
        const target = (local ? document.querySelector<HTMLInputElement>("[data-list-search]") : null) ?? input.current;
        if (!target) return;
        e.preventDefault();
        target.focus();
        target.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [local]);
  if (local) return <div className="mx-auto hidden w-full max-w-[420px] sm:block" aria-hidden />;
  return (
    <form
      role="search"
      className="mx-auto hidden w-full max-w-[420px] sm:block"
      onSubmit={(e) => {
        e.preventDefault();
        const t = q.trim();
        router.push(t ? `/audience?q=${encodeURIComponent(t)}` : "/audience");
        input.current?.blur();
      }}
    >
      <label className="flex h-8 items-center gap-2 rounded-lg border border-border bg-white px-2.5 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-foreground/30">
        <Search className="size-4 text-muted-foreground" />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search leads by name, role, company"
          aria-label="Search leads"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
        {q ? (
          <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
            <X className="size-3.5" />
          </button>
        ) : (
          <kbd className="font-sans text-[11px] text-muted-foreground">⌘K</kbd>
        )}
      </label>
    </form>
  );
}

function BudgetPill({ budget }: { budget: { limit: number; spent: number } }) {
  const pct = Math.min(100, (budget.spent / budget.limit) * 100);
  return (
    <Link
      href="/economics"
      title="Your live spend this period. Opens Usage & costs."
      className="hidden h-8 items-center gap-2 rounded-lg border border-border px-2.5 text-xs font-medium whitespace-nowrap hover:bg-muted/60 sm:inline-flex"
    >
      <span className="tabular-nums">
        ${budget.spent.toFixed(2)} <span className="font-normal text-muted-foreground">of ${budget.limit.toFixed(0)}</span>
      </span>
      <span className="h-1 w-10 overflow-hidden rounded-full bg-muted">
        <span className={cn("block h-full rounded-full", pct > 80 ? "bg-rose-500" : "bg-foreground/70")} style={{ width: `${pct}%` }} />
      </span>
    </Link>
  );
}

function AccountMenu({ user, businessName }: { user: ShellProps["user"]; businessName: string }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} type="button" onClick={() => setOpen((o) => !o)} aria-label="Account" className="mt-1 rounded-full ring-offset-2 hover:ring-2 hover:ring-border">
        <Avatar src={user.avatar} name={user.username} size={28} />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="start" className="w-56 rounded-lg border border-border bg-card p-1 text-sm shadow-lg">
        <div className="px-2.5 py-2">
          <div className="font-medium">@{user.username}</div>
          <div className="text-xs text-muted-foreground">{businessName}</div>
        </div>
        <Link href="/business" onClick={() => setOpen(false)} className="block rounded-md px-2.5 py-1.5 hover:bg-muted">
          Settings
        </Link>
        <form action="/api/auth/logout" method="post">
          <button type="submit" className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-muted">
            <LogOut className="size-3.5 text-muted-foreground" />
            Sign out
          </button>
        </form>
      </Popover>
    </>
  );
}
