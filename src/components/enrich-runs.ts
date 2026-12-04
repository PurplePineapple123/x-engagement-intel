"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";

/**
 * Client-side tracker for enrichments in flight, shared by the Enrich buttons and the lead cards.
 * Runs happen on the server in the background (POST /api/enrich/run). While anything runs this polls
 * /api/enrich/progress; each lead leaves the running set the moment the server says it's done (or failed),
 * so a spinner can never outlive its result.
 */
export type Step = "queued" | "crawl" | "rules" | "posts" | "email" | "linkedin" | "done";
/** A contact field someone clicked on its own (Find email, Find LinkedIn). */
export type Field = "email" | "linkedin";

interface State {
  running: ReadonlySet<string>;
  steps: Readonly<Record<string, Step>>;
  errors: Readonly<Record<string, string>>;
  /** For field lookups: which fields each running lead is getting. Absent for a full Enrich. */
  fields: Readonly<Record<string, readonly Field[]>>;
  /** Bumps each time a lead finishes, so the page can refresh and show the result. */
  landed: number;
}

let state: State = { running: new Set(), steps: {}, errors: {}, fields: {}, landed: 0 };
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
/** When each lead last moved, to give up on a run the server lost (e.g. the function was stopped). */
const lastMove = new Map<string, number>();
const STALL_MS = 4 * 60_000;

function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

function finish(ids: string[], error?: string | null) {
  if (!ids.length) return;
  const running = new Set(state.running);
  const errors = { ...state.errors };
  const steps = { ...state.steps };
  for (const id of ids) {
    running.delete(id);
    lastMove.delete(id);
    steps[id] = "done";
    if (error) errors[id] = error;
  }
  set({ running, errors, steps, landed: state.landed + 1 });
}

async function poll() {
  timer = null;
  const ids = [...state.running];
  if (!ids.length) return;
  try {
    const res = await fetch(`/api/enrich/progress?ids=${encodeURIComponent(ids.join(","))}`, { cache: "no-store" });
    if (res.ok) {
      const got = (await res.json()) as Record<string, string>;
      const steps = { ...state.steps };
      const done: string[] = [];
      const failed: [string, string][] = [];
      const now = Date.now();
      for (const id of ids) {
        const s = got[id];
        if (s && s !== steps[id]) lastMove.set(id, now);
        if (s === "done") done.push(id);
        else if (s?.startsWith("error:")) failed.push([id, s.slice(6)]);
        else if (s) steps[id] = s as Step;
        if (now - (lastMove.get(id) ?? now) > STALL_MS) failed.push([id, "The run stopped before it finished. Nothing more was charged; try again."]);
      }
      set({ steps });
      finish(done);
      for (const [id, err] of failed) finish([id], err);
    }
  } catch {
    // Progress is a best effort; the next poll tries again.
  }
  if (state.running.size) timer = setTimeout(poll, 1500);
}

export const enrichRuns = {
  /**
   * Queues the leads on the server and tracks them: a full Enrich (company and fit), or with `only`,
   * just those contact fields. Resolves with an error message, or null once queued.
   */
  async start(ids: string[], only?: Field[]): Promise<string | null> {
    const running = new Set(state.running);
    const steps = { ...state.steps };
    const errors = { ...state.errors };
    const fields = { ...state.fields };
    const now = Date.now();
    for (const id of ids) {
      running.add(id);
      steps[id] = "queued";
      lastMove.set(id, now);
      delete errors[id];
      if (only?.length) fields[id] = only;
      else delete fields[id];
    }
    set({ running, steps, errors, fields });
    try {
      const res = await fetch("/api/enrich/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids, fields: only }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; ids?: string[] };
      if (!res.ok || !body.ok) {
        const msg = body.error ?? "Couldn't start enrichment.";
        finish(ids, msg);
        return msg;
      }
      // Leads the server skipped (not in your list) stop here instead of spinning.
      const queued = new Set(body.ids ?? ids);
      finish(ids.filter((id) => !queued.has(id)));
    } catch {
      finish(ids, "Couldn't reach the server. Try again.");
      return "Couldn't reach the server.";
    }
    if (!timer) timer = setTimeout(poll, 1000);
    return null;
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

/** Refreshes the page's data whenever an enrichment lands, so its result replaces the progress row. Mount once per list. */
export function useRefreshOnEnrich() {
  const router = useRouter();
  const { landed } = useEnrichRuns();
  const first = useRef(landed);
  useEffect(() => {
    if (landed !== first.current) router.refresh();
  }, [landed, router]);
}
