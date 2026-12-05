"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { backfillMediaAction, setOwnAutoAction, syncOlderPostsAction, syncPostsAction, type ActionResult } from "@/app/actions";
import { cn } from "@/lib/utils";
import type { SyncRange } from "@/lib/sync-ranges";

/** Syncs your recent posts from X. Checking a single post by URL lives in the sidebar ("Check a post"). */
export interface AutoCheck {
  on: boolean;
  lastAt: string | null;
  note: string | null;
  /** Typical cost of one new post per day while it's auto-monitored (from your recent posts). */
  perDay: number;
  /** One post read, images included. */
  perPost: number;
  days: number;
}

export function PostsToolbar({
  mode,
  syncOptions,
  auto,
}: {
  mode: "live" | "synthetic";
  syncOptions: { value: string; label: string; estimate: string }[];
  auto?: AutoCheck;
}) {
  const [pending, start] = useTransition();
  const [range, setRange] = useState(syncOptions[0]?.value ?? "latest");
  const syncEstimate = syncOptions.find((o) => o.value === range)?.estimate ?? "";
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-row-reverse flex-wrap items-center gap-x-3 gap-y-1">
      <div className="flex">
        <select
          value={range}
          onChange={(e) => {
            setRange(e.target.value);
            setMsg(null);
          }}
          aria-label="Which posts to sync"
          className="h-8 rounded-l-lg border border-r-0 border-border bg-card px-2 text-[13px]"
        >
          {syncOptions.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`${control} rounded-l-none`}
          disabled={pending}
          onClick={() => start(async () => setMsg(await syncPostsAction(range as SyncRange)))}
          data-tip={mode === "live" ? syncEstimate : "Synthetic mode: no X API calls are made."}
        >
          <RefreshCw className={pending ? "animate-spin" : ""} />
          {pending ? "Syncing…" : "Sync posts"}
        </button>
      </div>
      {auto && <AutoCheckSwitch auto={auto} mode={mode} />}
      {msg && <div className="max-w-80 truncate text-[12px] text-muted-foreground">{msg.ok ? msg.message : <span className="text-rose-600">{msg.error}</span>}</div>}
    </div>
  );
}

const usd = (n: number) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
const when = (iso: string) => new Date(iso).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" });

/** "Auto-check new posts": hourly sync of new posts; each new one is scanned for leads and auto-monitored. */
function AutoCheckSwitch({ auto, mode }: { auto: AutoCheck; mode: "live" | "synthetic" }) {
  const [pending, start] = useTransition();
  const [on, setOn] = useState(auto.on);
  const [err, setErr] = useState<string | null>(null);
  const cost =
    `Each new post: ${usd(auto.perPost)} to read, then about ${usd(auto.perDay)} a day while it's auto-monitored ` +
    `(up to ${auto.days} days, based on your recent posts). Never spends past your budget cap.`;
  const last = auto.lastAt ? `\nLast check ${when(auto.lastAt)}${auto.note ? `: ${auto.note}` : ""}` : "";
  const tip =
    mode !== "live"
      ? "Sample data: auto-check only runs on your live X posts."
      : on
        ? `On: checks X for new posts every hour, finds leads on each new one and keeps auto-monitoring it.\n${cost}${last}\nClick to turn off.`
        : `Check X for new posts every hour, find leads on each new one and keep auto-monitoring it.\n${cost}${auto.note ? `\n${auto.note}` : ""}`;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Auto-check new posts"
      disabled={pending || mode !== "live"}
      onClick={() => {
        const next = !on;
        setOn(next);
        setErr(null);
        start(async () => {
          const r = await setOwnAutoAction(next);
          if (!r.ok) {
            setOn(!next);
            setErr("Couldn't change it. Try again.");
          }
        });
      }}
      data-tip={err ?? tip}
      className="inline-flex h-8 items-center gap-1.5 text-[12px] text-muted-foreground disabled:opacity-50"
    >
      Auto-check new posts
      <span className={cn("relative h-4 w-7 rounded-full transition-colors", on ? "bg-foreground" : "bg-zinc-300")}>
        <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
      </span>
    </button>
  );
}

/** Bottom-of-list button: pages further back through your timeline and adds those posts. */
export function SyncOlderButton({ label }: { label: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-col items-center gap-1">
      <Button variant="outline" size="sm" disabled={pending} onClick={() => start(async () => setMsg(await syncOlderPostsAction()))}>
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <History className="size-3.5" />}
        {pending ? "Syncing older posts…" : label}
      </Button>
      {msg && <span className={msg.ok ? "text-xs text-muted-foreground" : "text-xs text-rose-600"}>{msg.ok ? msg.message : msg.error}</span>}
    </div>
  );
}

/** Loads images for posts synced before images were stored: runs once, on its own, with a quiet note. */
export function MediaBackfill({ count }: { count: number }) {
  const router = useRouter();
  const [state, setState] = useState<"running" | "done">("running");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    backfillMediaAction().then(() => {
      setState("done");
      router.refresh();
    });
  }, [router]);
  if (state === "done") return null;
  return (
    <p className="mb-3 inline-flex items-center gap-2 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" /> Loading images for {count} post{count === 1 ? "" : "s"}…
    </p>
  );
}
