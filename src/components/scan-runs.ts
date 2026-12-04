"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import type { ScanState } from "@/lib/scans";

/**
 * Lead scans in flight, shared by every Find leads button and the post page's progress strip. It lives outside
 * React, so it keeps polling /api/scan/status while the person moves between pages, and stops once scans end.
 */
let scans: Readonly<Record<string, ScanState>> = {};
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;

const idle = (postId: string): ScanState => ({
  postId,
  running: false,
  step: null,
  counts: {},
  found: 0,
  scored: 0,
  toScore: 0,
  error: null,
  finishedAt: null,
});

function put(list: ScanState[]) {
  const next = { ...scans };
  for (const s of list) next[s.postId] = s;
  scans = next;
  for (const l of listeners) l();
}

async function poll() {
  timer = null;
  const ids = Object.values(scans)
    .filter((s) => s.running)
    .map((s) => s.postId);
  if (!ids.length) return;
  try {
    const res = await fetch(`/api/scan/status?ids=${encodeURIComponent(ids.join(","))}`, { cache: "no-store" });
    if (res.ok) put((await res.json()) as ScanState[]);
  } catch {
    // A missed poll just tries again.
  }
  if (Object.values(scans).some((s) => s.running)) timer = setTimeout(poll, 1200);
}

function schedule(ms: number) {
  if (!timer) timer = setTimeout(poll, ms);
}

export const scanRuns = {
  /** Starts a scan. Resolves with an error message, or null once it's running. */
  async start(postId: string): Promise<string | null> {
    put([{ ...idle(postId), running: true, step: "like" }]);
    try {
      const res = await fetch("/api/scan/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ postId }),
      });
      const r = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      // 409: it's already running (another tab); just follow it.
      if (!res.ok && res.status !== 409) {
        const error = r.error ?? "Couldn’t start the scan.";
        put([{ ...idle(postId), error }]);
        return error;
      }
    } catch {
      put([{ ...idle(postId), error: "Couldn’t reach the app. Check your connection." }]);
      return "Couldn’t reach the app.";
    }
    schedule(700);
    return null;
  },
  /** Seeds from the server render, and resumes following a scan that started elsewhere (another tab, before a reload). */
  seed(s: ScanState) {
    const known = scans[s.postId];
    if (known?.running && !s.running) return; // our own poll will see it end
    if (!known || !known.running) put([s]);
    if (s.running) schedule(700);
  },
  clearError(postId: string) {
    const s = scans[postId];
    if (s?.error) put([{ ...s, error: null }]);
  },
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** One post's scan. `initial` comes from the server render, so a reload mid-scan picks the progress back up. */
export function useScan(postId: string, initial?: ScanState): ScanState {
  useEffect(() => {
    if (initial) scanRuns.seed(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postId, initial?.running]);
  const s = useSyncExternalStore(
    subscribe,
    () => scans[postId],
    () => initial,
  );
  return s ?? initial ?? idle(postId);
}

/**
 * Keeps a page's server data in step with a running scan: refreshes as people are found or scored (at most
 * every 2.5s) so leads stream into the list, then once more when the scan ends.
 */
export function useRefreshWhileScanning(s: ScanState) {
  const router = useRouter();
  const last = useRef({ at: 0, key: "", running: s.running });
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const key = `${s.found}:${s.scored}`;
  useEffect(() => {
    const prev = last.current;
    const ended = prev.running && !s.running;
    last.current = { ...prev, running: s.running };
    if (ended) {
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
      router.refresh();
      return;
    }
    if (!s.running || key === prev.key) return;
    last.current.key = key;
    if (pending.current) return;
    const wait = Math.max(0, prev.at + 2500 - Date.now());
    pending.current = setTimeout(() => {
      pending.current = null;
      last.current.at = Date.now();
      router.refresh();
    }, wait);
  }, [s.running, key, router]);
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    },
    [],
  );
}
