"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, X } from "lucide-react";
import { checkPostAction } from "@/app/actions";
import { XLogo } from "./verdict";

/**
 * The app's main action: paste a post link, see what it costs, open the post to find its engagers.
 * Lives at the top of the sidebar so it's one click away from any page.
 */
export function CheckPostButton({ mode, cost, compact }: { mode: "live" | "synthetic"; cost: number; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`flex ${compact ? "h-8 text-[13px]" : "h-10 text-sm"} w-full items-center justify-center gap-2 rounded-lg bg-primary font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none`}
      >
        <XLogo className="size-3.5" />
        Check a post
      </button>
      {/* Portaled: the sticky sidebar is its own stacking context, so the page's sticky toolbars would paint over it. */}
      {open && createPortal(<CheckPostDialog mode={mode} cost={cost} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function CheckPostDialog({ mode, cost, onClose }: { mode: "live" | "synthetic"; cost: number; onClose: () => void }) {
  const router = useRouter();
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = () =>
    start(async () => {
      setError(null);
      const r = await checkPostAction(url.trim());
      if (!r.ok) return setError(r.error);
      onClose();
      router.push(`/posts/${encodeURIComponent(r.id)}`);
    });

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[18vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="check-post-title"
        className="w-full max-w-[460px] rounded-xl border border-border bg-card p-5 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (url.trim()) submit();
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="check-post-title" className="text-base font-semibold">
              Check a post
            </h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Paste a link to one of your X posts to see who engaged and who fits.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="-mt-1 -mr-1 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X className="size-4" />
          </button>
        </div>
        <div className="relative mt-4">
          <XLogo className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={input}
            value={url}
            onChange={(e) => {
              setUrl(e.target.value);
              setError(null);
            }}
            placeholder="https://x.com/you/status/…"
            aria-label="Post URL"
            className="h-10 w-full rounded-lg border border-border bg-background pr-3 pl-9 text-sm placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          />
        </div>
        <div className="mt-2 min-h-4 text-xs">
          {error ? (
            <span className="text-rose-600">{error}</span>
          ) : mode === "live" ? (
            <span className="text-muted-foreground">
              {`Reads this post from X: ≤ $${cost.toFixed(3)}, free if it's already here. You'll see the cost to find its engagers before anything else runs.`}
            </span>
          ) : (
            <span className="text-muted-foreground">Synthetic mode: no X API calls are made.</span>
          )}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-9 rounded-lg px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending || !url.trim()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/85 disabled:opacity-40"
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
            {pending ? "Checking…" : "Check post"}
          </button>
        </div>
      </form>
    </div>
  );
}
