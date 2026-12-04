"use client";

import { useSyncExternalStore } from "react";

/**
 * Client-side tracker for enrichments in flight, shared by the Enrich buttons and the lead cards.
 * While anything runs it polls /api/enrich/progress so each card can show the step it's on.
 */
export type Step = "queued" | "crawl" | "rules" | "posts" | "email" | "done";

interface State {
  running: ReadonlySet<string>;
  steps: Readonly<Record<string, Step>>;
  errors: Readonly<Record<string, string>>;
}

let state: State = { running: new Set(), steps: {}, errors: {} };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

async function poll() {
  timer = null;
  const ids = [...state.running];
  if (!ids.length) return;
  try {
    const res = await fetch(`/api/enrich/progress?ids=${encodeURIComponent(ids.join(","))}`, { cache: "no-store" });
    if (res.ok) {
      const got = (await res.json()) as Record<string, Step>;
      const steps = { ...state.steps };
      // A "done" left over from an earlier run is ignored until the server has moved this run along.
      for (const id of ids) if (got[id] && !(got[id] === "done" && steps[id] === "queued")) steps[id] = got[id];
      set({ steps });
    }
  } catch {
    // Progress is cosmetic; the run itself reports success or failure.
  }
  if (state.running.size) timer = setTimeout(poll, 1000);
}

export const enrichRuns = {
  start(ids: string[]) {
    const running = new Set(state.running);
    const steps = { ...state.steps };
    const errors = { ...state.errors };
    for (const id of ids) {
      running.add(id);
      steps[id] = "queued";
      delete errors[id];
    }
    set({ running, steps, errors });
    if (!timer) timer = setTimeout(poll, 600);
  },
  finish(ids: string[], error?: string | null) {
    const running = new Set(state.running);
    const errors = { ...state.errors };
    for (const id of ids) {
      running.delete(id);
      if (error) errors[id] = error;
    }
    set({ running, errors });
  },
  dismiss(id: string) {
    const errors = { ...state.errors };
    delete errors[id];
    set({ errors });
  },
};

export function useEnrichRuns(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
