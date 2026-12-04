"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Radar } from "lucide-react";
import { Button } from "@/components/ui/button";
import { setMonitorAction } from "@/app/actions";
import { cn } from "@/lib/utils";

/** "Auto-monitor" switch for a post: re-scans on a schedule and scores new people. */
export function MonitorToggle(props: {
  postId: string;
  on: boolean;
  nextAt: string | null;
  lastNote: string | null;
  stopsAt: string;
  perDay: number;
  remaining: number;
  disabledReason?: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
  const stop = new Date(props.stopsAt).toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const set = (on: boolean) =>
    start(async () => {
      const r = await setMonitorAction(props.postId, on);
      if (r.ok) {
        setOpen(false);
        setErr(null);
        router.refresh();
      } else setErr(r.error);
    });
  return (
    <div className="relative inline-flex items-center">
      <button
        type="button"
        role="switch"
        aria-checked={props.on}
        disabled={pending || Boolean(props.disabledReason && !props.on)}
        onClick={() => (props.on ? set(false) : setOpen((o) => !o))}
        title={props.disabledReason ?? (props.on && props.lastNote ? `Last run: ${props.lastNote}` : undefined)}
        className={cn(
          "inline-flex h-8 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors disabled:opacity-50",
          props.on ? "border-emerald-300 bg-emerald-50 text-emerald-800" : "border-border bg-card text-muted-foreground hover:text-foreground",
        )}
      >
        <Radar className={cn("size-4", props.on && "animate-pulse")} />
        {props.on ? (props.nextAt ? `Auto-monitor on · next ${when(props.nextAt)}` : "Auto-monitor on") : "Auto-monitor"}
        <span className={cn("relative h-4 w-7 rounded-full transition-colors", props.on ? "bg-emerald-500" : "bg-zinc-300")}>
          <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", props.on ? "left-3.5" : "left-0.5")} />
        </span>
      </button>
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />}
      {open && (
        <div className="absolute left-0 top-full z-20 mt-2 w-80 rounded-xl border border-border bg-card p-4 text-left text-xs shadow-xl">
          <div className="mb-1.5 font-medium">Watch this post automatically</div>
          <p className="mb-2 text-muted-foreground">
            Re-scans every hour while the post is under 2 days old, then once a day until {stop} (X stops returning replies after 7 days). New people are scored as
            they show up.
          </p>
          <div className="mb-2 flex justify-between border-t border-border pt-2 font-medium">
            <span>Worst case per day</span>
            <span className="tabular-nums">≈ ${props.perDay.toFixed(2)}</span>
          </div>
          <p className="mb-2 text-muted-foreground">
            X charges each person once per day, so repeat scans mostly cost only new engagers. It stops by itself if you reach your cap (${props.remaining.toFixed(2)} left).
          </p>
          {err && <p className="mb-2 text-rose-600">{err}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={pending} onClick={() => set(true)}>
              Turn on
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
