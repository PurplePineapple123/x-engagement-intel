"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, MoreHorizontal, RefreshCw, UserPlus } from "lucide-react";
import { setCompetitorFollowerDailyAction } from "@/app/actions";
import { Popover } from "@/components/ui/popover";
import { control } from "@/components/ui/control";
import { cn } from "@/lib/utils";

export interface CompetitorFollowersProps {
  competitorId: number;
  username: string;
  followers: number | null;
  scopeOk: boolean;
  started: boolean;
  startedAt: string | null;
  total: number;
  newThisWeek: number;
  newQualifiedThisWeek: number;
  daily: boolean;
  cap: number;
  capOptions: number[];
  nextAt: string | null;
  lastAt: string | null;
  lastNote: string | null;
  aiOn: boolean;
  running: boolean;
  runDone: number;
  runError: string | null;
  remaining: number;
  live: boolean;
  /** Cost of starting, for each size on offer. */
  starts: { size: number; cost: number }[];
  /** A daily check: a quiet day, about a month of quiet days, and the most one check can cost at each cap. */
  check: { typical: number; perMonth: number; worstByCap: Record<number, number> };
}

const money = (n: number) => (n < 0.01 && n > 0 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);
const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });

/**
 * New followers of one tracked competitor, as a cell in the competitors table: a toggle to start watching,
 * then "+N this week" with a Daily switch and a small menu for the per-check cap and Check now. Costs sit in
 * tooltips and the menu, never in a paragraph on the page.
 */
export function CompetitorFollowersCell(p: CompetitorFollowersProps) {
  const router = useRouter();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(p.starts[1]?.size ?? p.starts[0]?.size ?? 50);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [pending, start] = useTransition();
  const running = p.running || starting;

  // The run happens in the background: refresh until it's done.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(t);
  }, [running, router]);

  const begin = async (startSize?: number) => {
    setErr(null);
    setStarting(true);
    setOpen(false);
    const r = await fetch("/api/competitors/followers", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ competitorId: p.competitorId, start: startSize }),
    }).then((x) => x.json() as Promise<{ ok: boolean; error?: string }>, () => ({ ok: false, error: "Couldn't reach the server." }));
    if (!r.ok) {
      setStarting(false);
      setErr(r.error ?? "Couldn't start.");
    }
    router.refresh();
    // A synthetic run can finish before the first refresh sees it running.
    setTimeout(() => setStarting(false), 4000);
  };
  const setDaily = (on: boolean, cap = p.cap) =>
    start(async () => {
      const r = await setCompetitorFollowerDailyAction(p.competitorId, on, cap);
      if (!r.ok) setErr(r.error);
      router.refresh();
    });

  const error = err ?? p.runError;
  const worst = p.check.worstByCap[p.cap] ?? 0;
  const startCost = p.starts.find((x) => x.size === size) ?? p.starts[0];
  const tooMuch = p.live && startCost.cost > p.remaining + 1e-9;
  const explain = `Reads @${p.username}'s newest followers${p.aiOn ? " and scores them for fit" : ""}, then each check stops at the first follower it has already seen. Everyone found joins Leads, marked via @${p.username}.`;

  if (p.live && !p.scopeOk)
    return (
      <a href="/api/auth/x/login" className="relative z-10 text-[12px] font-medium text-amber-800 hover:underline" data-tip="X needs the follows.read permission: sign in with X once more">
        Sign in to watch
      </a>
    );

  if (running)
    return (
      <span className="relative z-10 inline-flex items-center gap-1.5 text-[12px] text-muted-foreground" data-tip="Runs in the background. You can leave this page.">
        <Loader2 className="size-3.5 animate-spin" />
        {p.runDone ? `Read ${p.runDone}…` : "Reading…"}
      </span>
    );

  if (!p.started)
    return (
      <div className="relative z-10">
        <button ref={anchor} type="button" onClick={() => setOpen((o) => !o)} className={cn(control, "h-7 px-2 text-[12px]")} data-tip={explain}>
          <UserPlus /> Watch
        </button>
        {error && <div className="mt-1 max-w-48 truncate text-[11px] text-rose-600" title={error}>{error}</div>}
        <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end" className="w-72 rounded-xl border border-border bg-card p-3 text-[13px] shadow-xl">
          <div className="font-medium">Watch @{p.username}&apos;s new followers</div>
          <p className="mt-0.5 text-[12px] text-muted-foreground">{explain}</p>
          <label className="mt-3 block text-[12px] text-muted-foreground">
            Start with their newest
            <select
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="mt-1 h-8 w-full rounded-md border border-border bg-card px-2 text-[13px] text-foreground"
            >
              {p.starts.map((x) => (
                <option key={x.size} value={x.size}>
                  {x.size} followers{p.live ? ` · ≈ ${money(x.cost)}` : ""}
                </option>
              ))}
            </select>
          </label>
          {tooMuch && <p className="mt-2 text-[12px] text-rose-600">That&apos;s more than the {money(p.remaining)} left in your spending cap.</p>}
          <div className="mt-3 flex items-center gap-2">
            <span className="text-[11px] text-muted-foreground">{p.live ? `Daily check after: ≈ ${money(p.check.typical)} a quiet day` : "Synthetic mode: no X calls"}</span>
            <button
              type="button"
              disabled={tooMuch}
              onClick={() => begin(size)}
              className="ml-auto h-8 rounded-md bg-foreground px-3 text-[13px] font-medium text-background hover:bg-foreground/85 disabled:opacity-50"
            >
              Start
            </button>
          </div>
        </Popover>
      </div>
    );

  return (
    <div className="relative z-10 flex items-center gap-2">
      <span
        className="text-[13px] tabular-nums"
        data-tip={`${p.total} tracked${p.startedAt ? ` since ${new Date(p.startedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}${p.lastAt ? ` · last check ${ago(p.lastAt)}${p.lastNote ? `: ${p.lastNote}` : ""}` : ""}`}
      >
        <span className="font-medium">+{p.newThisWeek}</span>
        <span className="text-muted-foreground"> wk</span>
        {p.aiOn && p.newQualifiedThisWeek > 0 && (
          <span className="ml-1.5 inline-flex items-center gap-1 font-medium">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {p.newQualifiedThisWeek}
          </span>
        )}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={p.daily}
        aria-label="Check daily"
        disabled={pending}
        onClick={() => setDaily(!p.daily)}
        data-tip={
          p.daily
            ? `Daily check on${p.nextAt ? `, next ${when(p.nextAt)}` : ""}. Click to turn off.`
            : p.live
              ? `Check once a day: ≈ ${money(p.check.typical)} a quiet day (≈ ${money(p.check.perMonth)}/month), never more than ${money(worst)} a check.`
              : "Check once a day."
        }
        className="ml-auto inline-flex items-center gap-1.5 text-[12px] text-muted-foreground disabled:opacity-50"
      >
        Daily
        <span className={cn("relative h-4 w-7 rounded-full transition-colors", p.daily ? "bg-foreground" : "bg-zinc-300")}>
          <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", p.daily ? "left-3.5" : "left-0.5")} />
        </span>
      </button>
      <button ref={anchor} type="button" onClick={() => setOpen((o) => !o)} title="Follower check settings" className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
        <MoreHorizontal className="size-3.5" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="end" className="w-64 rounded-xl border border-border bg-card p-3 text-[13px] shadow-xl">
        <div className="font-medium">@{p.username}&apos;s followers</div>
        <p className="mt-0.5 text-[12px] text-muted-foreground">
          {p.total} tracked · {p.newThisWeek} new this week
          {p.lastAt ? ` · last check ${ago(p.lastAt)}` : ""}
        </p>
        <label className="mt-3 block text-[12px] text-muted-foreground">
          Most followers one check reads
          <select
            value={p.cap}
            disabled={pending}
            onChange={(e) => setDaily(p.daily, Number(e.target.value))}
            className="mt-1 h-8 w-full rounded-md border border-border bg-card px-2 text-[13px] text-foreground"
          >
            {p.capOptions.map((c) => (
              <option key={c} value={c}>
                {c}
                {p.live ? ` · never more than ${money(p.check.worstByCap[c] ?? 0)}` : ""}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => begin()} className={cn(control, "mt-3 w-full justify-center")} title={p.live ? `Usually ≈ ${money(p.check.typical)}; never more than ${money(worst)}.` : undefined}>
          <RefreshCw /> Check now
        </button>
        {error && <p className="mt-2 text-[12px] text-rose-600">{error}</p>}
      </Popover>
    </div>
  );
}
