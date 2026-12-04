"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { FollowerRun } from "@/lib/followers";

/**
 * The background follower run, shared by the Followers panel and the sidebar. It lives outside React, so it
 * keeps polling /api/followers/status while the person moves between pages, and stops once the run ends.
 */
const IDLE: FollowerRun = {
  running: false,
  phase: null,
  done: 0,
  target: 0,
  error: null,
};

let state: FollowerRun = IDLE;
/** Bumped each time a run ends, so a page can refresh its data once. */
let finished = 0;
/** The last `finished` value a page refreshed for. A run that ended while the person was on another page still triggers one refresh. */
let refreshedFor = 0;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function set(next: FollowerRun) {
  if (state.running && !next.running) finished++;
  state = next;
  for (const l of listeners) l();
}

async function poll() {
  timer = null;
  try {
    const res = await fetch("/api/followers/status", { cache: "no-store" });
    if (res.ok) set((await res.json()) as FollowerRun);
  } catch {
    // A missed poll just tries again.
  }
  if (state.running) timer = setTimeout(poll, 1500);
}

export const followerRuns = {
  /** Starts a check or a scoring pass. Resolves with an error message, or null once it's running. */
  async start(kind: "check" | "score", limit?: number): Promise<string | null> {
    try {
      const res = await fetch("/api/followers/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, limit }),
      });
      const r = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok && res.status !== 409) return r.error ?? "Couldn’t start the check.";
    } catch {
      return "Couldn’t reach the app. Check your connection.";
    }
    set({
      ...IDLE,
      running: true,
      phase: kind === "score" ? "scoring" : "reading",
    });
    if (!timer) timer = setTimeout(poll, 800);
    return null;
  },
  /** Seeds the store from the server render, and resumes polling a run that started elsewhere. */
  seed(run: FollowerRun) {
    if (state.running && !run.running) return; // our own poll will see it end
    if (!state.running) set(run);
    if (run.running && !timer) timer = setTimeout(poll, 800);
  },
  /** True once per ended run: the caller should refresh its data. */
  takeFinished() {
    if (finished === refreshedFor) return false;
    refreshedFor = finished;
    return true;
  },
  clearError() {
    set({ ...state, error: null });
  },
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useFollowerRun(initial?: FollowerRun): {
  run: FollowerRun;
  finished: number;
} {
  useEffect(() => {
    if (initial) followerRuns.seed(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial?.running]);
  const run = useSyncExternalStore(
    subscribe,
    () => state,
    () => initial ?? IDLE,
  );
  const n = useSyncExternalStore(
    subscribe,
    () => finished,
    () => 0,
  );
  return { run: run === IDLE && initial ? initial : run, finished: n };
}

/** "Reading followers · 40 of 100" / "Scoring 100 followers". */
export function runLabel(r: FollowerRun) {
  if (r.phase === "scoring") return r.target ? `Scoring ${r.target} follower${r.target === 1 ? "" : "s"}` : "Scoring followers";
  if (r.target) return `Reading followers · ${r.done} of ${r.target}`;
  return r.done ? `Reading followers · ${r.done}` : "Reading followers";
}
