"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, RefreshCw, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setCompetitorFollowerDailyAction } from "@/app/actions";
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

/** New followers of one tracked competitor: start, check now, daily check with a cap, cost shown first. */
export function CompetitorFollowers(p: CompetitorFollowersProps) {
  const router = useRouter();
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
  const wrap = "mb-4 rounded-xl border border-border bg-card px-4 py-3";

  if (p.live && !p.scopeOk) {
    return (
      <div className={cn(wrap, "flex flex-wrap items-center gap-3 border-amber-200 bg-amber-50/60 text-sm")}>
        <UserPlus className="size-4 text-amber-700" />
        <span className="flex-1 text-amber-900">Sign in with X once more so the app can read @{p.username}&apos;s followers (X&apos;s follows.read permission).</span>
        <a href="/api/auth/x/login" className="rounded-lg bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90">
          Sign in with X
        </a>
      </div>
    );
  }

  const progress = (
    <span className="inline-flex items-center gap-2 text-xs text-muted-foreground" title="Runs in the background. You can leave this page.">
      <Loader2 className="size-3.5 animate-spin" />
      {p.runDone ? `Read ${p.runDone} followers…` : "Reading followers…"}
    </span>
  );

  if (!p.started) {
    const s = p.starts.find((x) => x.size === size) ?? p.starts[0];
    const tooMuch = p.live && s.cost > p.remaining + 1e-9;
    return (
      <div className={wrap}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">Track new followers of @{p.username}</div>
            <p className="mt-0.5 max-w-xl text-xs text-muted-foreground">
              {p.followers ? `They have ${p.followers.toLocaleString("en-US")} followers, so the app never reads them all. ` : ""}
              It reads their newest followers now{p.aiOn ? " and scores them for fit" : ""}, then each check only reads until it reaches someone it has
              already seen. Everyone found joins All leads, marked via @{p.username}.
            </p>
          </div>
          {running ? (
            progress
          ) : (
            <div className="flex flex-col items-end gap-1">
              <div className="flex">
                <select
                  value={size}
                  onChange={(e) => setSize(Number(e.target.value))}
                  aria-label="How many of their newest followers to read first"
                  className="h-8 rounded-l-lg border border-r-0 border-border bg-card px-2 text-sm"
                >
                  {p.starts.map((x) => (
                    <option key={x.size} value={x.size}>
                      Newest {x.size}
                      {p.live ? ` · ≈ ${money(x.cost)}` : ""}
                    </option>
                  ))}
                </select>
                <Button size="sm" className="rounded-l-none" disabled={tooMuch} onClick={() => begin(size)}>
                  <UserPlus />
                  Track followers
                </Button>
              </div>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {p.live ? `Then ≈ ${money(p.check.typical)} a quiet day if you turn on the daily check` : "Synthetic mode: no X API calls are made."}
              </span>
            </div>
          )}
        </div>
        {tooMuch && !running && <p className="mt-2 text-xs text-rose-600">That’s more than the {money(p.remaining)} left in your spending cap.</p>}
        {error && !running && <p className="mt-2 text-xs text-rose-600">{error}</p>}
      </div>
    );
  }

  const worst = p.check.worstByCap[p.cap] ?? 0;
  return (
    <div className={wrap}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className="text-sm font-medium">New followers of @{p.username}</span>
        <Link href="/audience" className="inline-flex items-baseline gap-1.5 text-sm hover:underline" title="They're in All leads, marked via this account">
          <span className="text-lg font-semibold tabular-nums">{p.newThisWeek}</span>
          <span className="text-muted-foreground">this week</span>
        </Link>
        {p.aiOn && (
          <span className="inline-flex items-baseline gap-1.5 text-sm">
            <span className="size-2 self-center rounded-full bg-emerald-500" />
            <span className="font-semibold tabular-nums">{p.newQualifiedThisWeek}</span>
            <span className="text-muted-foreground">qualified</span>
          </span>
        )}
        <span className="text-sm text-muted-foreground">
          <span className="font-semibold tabular-nums text-foreground">{p.total}</span> tracked
          {p.startedAt ? ` since ${new Date(p.startedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}
        </span>
        {running ? (
          progress
        ) : (
          <span className="max-w-xs min-w-0 truncate text-xs text-muted-foreground" title={p.lastNote ?? undefined}>
            {p.lastAt ? `Last check ${ago(p.lastAt)}${p.lastNote ? `: ${p.lastNote}` : ""}` : null}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <select
            value={p.cap}
            disabled={pending}
            onChange={(e) => setDaily(p.daily, Number(e.target.value))}
            aria-label="Most followers one check reads"
            title={p.live ? `The most one check reads. At this cap a check never costs more than ${money(worst)}.` : "The most one check reads."}
            className="h-8 rounded-lg border border-border bg-card px-2 text-sm"
          >
            {p.capOptions.map((c) => (
              <option key={c} value={c}>
                Cap {c}/check{p.live ? ` · ≤ ${money(p.check.worstByCap[c] ?? 0)}` : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            role="switch"
            aria-checked={p.daily}
            disabled={pending}
            onClick={() => setDaily(!p.daily)}
            title={
              p.live
                ? `Checks once a day on its own. A quiet day is about ${money(p.check.typical)} (≈ ${money(p.check.perMonth)}/month); it stops by itself at your spending cap.`
                : "Checks once a day on its own."
            }
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors disabled:opacity-50",
              p.daily ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <CalendarClock className="size-4" />
            {p.daily ? (p.nextAt ? `Daily · next ${when(p.nextAt)}` : "Daily check on") : p.live ? `Check daily · ≈ ${money(p.check.typical)}/day` : "Check daily"}
            <span className={cn("relative h-4 w-7 rounded-full transition-colors", p.daily ? "bg-emerald-500" : "bg-zinc-300")}>
              <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", p.daily ? "left-3.5" : "left-0.5")} />
            </span>
          </button>
          <Button
            size="sm"
            disabled={running}
            onClick={() => begin()}
            title={p.live ? `Usually ≈ ${money(p.check.typical)}; never more than ${money(worst)}.` : undefined}
          >
            {running ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {running ? "Checking…" : "Check now"}
          </Button>
        </div>
      </div>
      {error && !running && <p className="mt-2 text-xs text-rose-600">{error}</p>}
    </div>
  );
}
