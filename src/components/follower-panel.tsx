"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, RefreshCw, Sparkles, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkFollowersAction, scoreFollowersAction, setFollowerDailyAction, type ActionResult } from "@/app/actions";
import { cn } from "@/lib/utils";

export interface FollowerPanelProps {
  mode: "live" | "synthetic";
  scopeOk: boolean;
  started: boolean;
  startedAt: string | null;
  total: number;
  newThisWeek: number;
  newQualifiedThisWeek: number;
  daily: boolean;
  nextAt: string | null;
  lastAt: string | null;
  lastNote: string | null;
  unscored: number;
  aiOn: boolean;
  remaining: number;
  /** Cost of the first check for each size on offer. */
  firstRun: { size: number; cost: number }[];
  /** A later check: a quiet day vs. the hard cap of one check. */
  check: { typical: number; worst: number };
  scoreCost: number;
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
const money = (n: number) => (n < 0.01 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

/** Follower tracking controls: start, check now, daily check, with the cost shown before anything runs. */
export function FollowerPanel(p: FollowerPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [size, setSize] = useState(p.firstRun[0]?.size ?? 100);
  const act = (key: string, fn: () => Promise<ActionResult>) =>
    start(async () => {
      setBusy(key);
      const r = await fn();
      setMsg(r);
      setBusy(null);
      if (r.ok) router.refresh();
    });

  if (!p.scopeOk) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3 text-sm">
        <UserPlus className="size-4 text-amber-700" />
        <span className="flex-1 text-amber-900">Sign in with X once more so the app can read your followers. X added a permission for it (follows.read).</span>
        <a href="/api/auth/x/login" className="rounded-lg bg-foreground px-3 py-1.5 text-sm font-medium text-background hover:opacity-90">
          Sign in with X
        </a>
      </div>
    );
  }

  const first = p.firstRun.find((f) => f.size === size) ?? p.firstRun[0];
  const tooMuch = (n: number) => n > p.remaining + 1e-9;

  if (!p.started) {
    return (
      <div className="rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium">Start tracking your followers</div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Reads your newest followers{p.aiOn ? " and scores them for fit" : ""}. After that, each check only reads until it reaches people it has already seen, so
              anyone who follows you later shows up as a new follower.
            </p>
          </div>
          <div className="flex">
            <select
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              aria-label="How many followers to read first"
              className="h-8 rounded-l-lg border border-r-0 border-border bg-card px-2 text-sm"
            >
              {p.firstRun.map((f) => (
                <option key={f.size} value={f.size}>
                  Newest {f.size} · ≈ {money(f.cost)}
                </option>
              ))}
            </select>
            <Button size="sm" className="rounded-l-none" disabled={pending || tooMuch(first.cost)} onClick={() => act("start", () => checkFollowersAction(size))}>
              {busy === "start" ? <Loader2 className="animate-spin" /> : <UserPlus />}
              Start tracking
            </Button>
          </div>
        </div>
        {tooMuch(first.cost) && <p className="mt-2 text-xs text-rose-600">That’s more than the {money(p.remaining)} left in your spending cap.</p>}
        {msg && <Note r={msg} />}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Stat n={p.newThisWeek} label="new this week" strong />
        {p.aiOn && <Stat n={p.newQualifiedThisWeek} label="qualified" dot="bg-emerald-500" />}
        <Stat n={p.total} label={`tracked${p.startedAt ? ` since ${new Date(p.startedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}`} />
        <span className="max-w-xs min-w-0 truncate text-xs text-muted-foreground" title={p.lastNote ?? undefined}>
          {p.lastAt ? `Last check ${ago(p.lastAt)}${p.lastNote ? `: ${p.lastNote}` : ""}` : null}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {p.aiOn && p.unscored > 0 && (
            <Button size="sm" variant="outline" disabled={pending || tooMuch(p.scoreCost)} onClick={() => act("score", scoreFollowersAction)} title={`≈ ${money(p.scoreCost)} AI`}>
              {busy === "score" ? <Loader2 className="animate-spin" /> : <Sparkles />}
              Score {p.unscored}
            </Button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={p.daily}
            disabled={pending}
            onClick={() => act("daily", () => setFollowerDailyAction(!p.daily))}
            title={`Checks once a day on its own. A quiet day costs about ${money(p.check.typical)}; it stops by itself at your spending cap.`}
            className={cn(
              "inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors disabled:opacity-50",
              p.daily ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            <CalendarClock className="size-4" />
            {p.daily ? (p.nextAt ? `Daily · next ${when(p.nextAt)}` : "Daily check on") : `Check daily · ≈ ${money(p.check.typical)}/day`}
            <span className={cn("relative h-4 w-7 rounded-full transition-colors", p.daily ? "bg-emerald-500" : "bg-zinc-300")}>
              <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", p.daily ? "left-3.5" : "left-0.5")} />
            </span>
          </button>
          <Button
            size="sm"
            disabled={pending}
            onClick={() => act("check", () => checkFollowersAction())}
            title={`Usually ≈ ${money(p.check.typical)}. Reads more only when many people followed you; never more than ${money(p.check.worst)}.`}
          >
            {busy === "check" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Check now
          </Button>
        </div>
      </div>
      {msg && <Note r={msg} />}
    </div>
  );
}

function Stat({ n, label, strong, dot }: { n: number; label: string; strong?: boolean; dot?: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 text-sm">
      {dot && <span className={cn("size-2 self-center rounded-full", dot)} />}
      <span className={cn("tabular-nums", strong ? "text-lg font-semibold" : "font-semibold")}>{n}</span>
      <span className="text-muted-foreground">{label}</span>
    </span>
  );
}

/** Errors only: a successful check already shows up as "Last check …" after the refresh. */
function Note({ r }: { r: ActionResult }) {
  if (r.ok) return null;
  return <p className="mt-2 text-xs text-rose-600">{r.error}</p>;
}
