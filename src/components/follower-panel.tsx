"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Loader2, RefreshCw, Sparkles, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setFollowerDailyAction, type ActionResult } from "@/app/actions";
import type { FollowerRun } from "@/lib/followers";
import { followerRuns, runLabel, useFollowerRun } from "./follower-run";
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
  /** Cost of the first check for each size on offer: total, X reads and AI scoring. */
  firstRun: { size: number; cost: number; x: number; ai: number }[];
  /** A later check: a quiet day vs. the hard cap of one check. */
  check: { typical: number; worst: number };
  scoreCost: number;
  run: FollowerRun;
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
  });
const money = (n: number) => (n < 0.01 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

/** Follower tracking controls: start, check now, daily check, with the cost shown before anything runs. */
export function FollowerPanel(p: FollowerPanelProps) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [size, setSize] = useState(p.firstRun[0]?.size ?? 100);
  const act = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      setMsg(r);
      if (r.ok) router.refresh();
    });

  // Checks and scoring run in the background (a server action would hold up every link until it finished).
  const { run, finished } = useFollowerRun(p.run);
  const [startErr, setStartErr] = useState<string | null>(null);
  const last = useRef<{ kind: "check" | "score"; limit?: number }>({
    kind: "check",
  });
  const begin = async (kind: "check" | "score", limit?: number) => {
    last.current = { kind, limit };
    setMsg(null);
    setStartErr(await followerRuns.start(kind, limit));
  };
  useEffect(() => {
    if (followerRuns.takeFinished()) router.refresh();
  }, [finished, router]);
  const error = startErr ?? run.error;
  const retry = () => {
    followerRuns.clearError();
    void begin(last.current.kind, last.current.limit);
  };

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
              Reads your newest followers
              {p.aiOn ? " and scores them for fit" : ""}. After that, each check only reads until it reaches people it has already seen, so anyone who follows
              you later shows up as a new follower.
            </p>
          </div>
          {run.running ? (
            <Progress run={run} />
          ) : (
            <div className="flex flex-col items-end gap-1">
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
                <Button size="sm" className="rounded-l-none" disabled={tooMuch(first.cost)} onClick={() => begin("check", size)}>
                  <UserPlus />
                  Start tracking
                </Button>
              </div>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {first.ai > 0 ? `${money(first.x)} X reads + ${money(first.ai)} AI scoring` : `${money(first.x)} in X reads`}
              </span>
            </div>
          )}
        </div>
        {tooMuch(first.cost) && !run.running && (
          <p className="mt-2 text-xs text-rose-600">That’s more than the {money(p.remaining)} left in your spending cap.</p>
        )}
        {error && !run.running && <ErrorNote text={error} onRetry={retry} />}
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <Stat n={p.newThisWeek} label="new this week" strong />
        {p.aiOn && <Stat n={p.newQualifiedThisWeek} label="qualified" dot="bg-emerald-500" />}
        <Stat
          n={p.total}
          label={`tracked${p.startedAt ? ` since ${new Date(p.startedAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` : ""}`}
        />
        {run.running ? (
          <Progress run={run} inline />
        ) : (
          <span className="max-w-xs min-w-0 truncate text-xs text-muted-foreground" title={p.lastNote ?? undefined}>
            {p.lastAt ? `Last check ${ago(p.lastAt)}${p.lastNote ? `: ${p.lastNote}` : ""}` : null}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          {p.aiOn && p.unscored > 0 && !run.running && (
            <Button size="sm" variant="outline" disabled={tooMuch(p.scoreCost)} onClick={() => begin("score")} title={`≈ ${money(p.scoreCost)} AI`}>
              <Sparkles />
              Score {p.unscored}
            </Button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={p.daily}
            disabled={pending}
            onClick={() => act(() => setFollowerDailyAction(!p.daily))}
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
            disabled={run.running}
            onClick={() => begin("check")}
            title={`Usually ≈ ${money(p.check.typical)}. Reads more only when many people followed you; never more than ${money(p.check.worst)}.`}
          >
            {run.running ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {run.running ? "Checking…" : "Check now"}
          </Button>
        </div>
      </div>
      {msg && <Note r={msg} />}
      {error && !run.running && <ErrorNote text={error} onRetry={retry} />}
    </div>
  );
}

/** Quiet progress for a background run. It keeps going if the person leaves the page. */
function Progress({ run, inline }: { run: FollowerRun; inline?: boolean }) {
  const pct = run.target && run.phase === "reading" ? Math.min(100, (run.done / run.target) * 100) : null;
  return (
    <div
      className={cn("flex min-w-0 items-center gap-2 text-xs text-muted-foreground", !inline && "w-64")}
      title="Runs in the background. You can leave this page."
    >
      <Loader2 className="size-3.5 shrink-0 animate-spin" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-foreground tabular-nums">{runLabel(run)}…</div>
        {!inline && (
          <>
            <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted">
              <div
                className={cn("h-full rounded-full bg-foreground/60 transition-all", pct === null && "w-1/3 animate-pulse")}
                style={pct === null ? undefined : { width: `${Math.max(4, pct)}%` }}
              />
            </div>
            <div className="mt-1 text-[11px]">Runs in the background. You can leave this page.</div>
          </>
        )}
      </div>
    </div>
  );
}

function ErrorNote({ text, onRetry }: { text: string; onRetry: () => void }) {
  return (
    <p className="mt-2 flex items-center gap-2 text-xs text-rose-600">
      <span className="min-w-0 truncate">{text}</span>
      <button type="button" onClick={onRetry} className="shrink-0 font-medium underline underline-offset-2 hover:text-rose-800">
        Retry
      </button>
    </p>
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
