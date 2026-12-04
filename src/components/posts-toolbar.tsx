"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { backfillMediaAction, syncOlderPostsAction, syncPostsAction, type ActionResult } from "@/app/actions";
import type { SyncRange } from "@/lib/sync-ranges";

/** Syncs your recent posts from X. Checking a single post by URL lives in the sidebar ("Check a post"). */
export function PostsToolbar({ mode, syncOptions }: { mode: "live" | "synthetic"; syncOptions: { value: string; label: string; estimate: string }[] }) {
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
      {msg && <div className="max-w-80 truncate text-[12px] text-muted-foreground">{msg.ok ? msg.message : <span className="text-rose-600">{msg.error}</span>}</div>}
    </div>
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
