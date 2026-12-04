"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type Verdict = "qualified" | "maybe" | "not";

export const VERDICTS: Verdict[] = ["qualified", "maybe", "not"];

export const VERDICT_STYLE: Record<Verdict, { label: string; key: string; dot: string; pill: string }> = {
  qualified: { label: "Qualified", key: "1", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-800 ring-emerald-600/20 hover:bg-emerald-100/70" },
  maybe: { label: "Maybe", key: "2", dot: "bg-amber-400", pill: "bg-amber-50 text-amber-800 ring-amber-500/25 hover:bg-amber-100/70" },
  not: { label: "Not a fit", key: "3", dot: "bg-zinc-400", pill: "bg-zinc-100 text-zinc-600 ring-zinc-500/15 hover:bg-zinc-200/60" },
};

/** Keyboard shortcut (1, 2, 3) to verdict. */
export const verdictForKey = (key: string): Verdict | null => VERDICTS.find((v) => VERDICT_STYLE[v].key === key) ?? null;

/**
 * The lead's verdict as one compact pill ("Qualified · 80"). Clicking it opens a small menu to correct
 * the AI; picking the AI's own verdict clears a correction.
 */
export function VerdictMenu({
  value,
  ai,
  score,
  corrected,
  onChange,
  className,
}: {
  value: Verdict | null;
  ai: Verdict;
  score: number | null;
  corrected: boolean;
  onChange: (v: Verdict) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const v = value ?? ai;
  const s = VERDICT_STYLE[v];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Close the menu only, not the quick view behind it.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={root} className={cn("relative inline-flex", className)}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={corrected ? "You corrected the AI. Click to change." : "AI verdict and fit score. Click to change."}
        className={cn(
          "inline-flex h-7 items-center gap-1.5 rounded-full pr-1.5 pl-2.5 text-xs font-medium whitespace-nowrap ring-1 transition-colors ring-inset",
          s.pill,
        )}
      >
        <span className={cn("size-1.5 rounded-full", s.dot)} />
        {s.label}
        {score != null && !corrected && <span className="tabular-nums opacity-60">{score}</span>}
        {corrected && <span className="rounded-full bg-violet-500/10 px-1.5 text-[10px] leading-4 font-medium text-violet-700">edited</span>}
        <ChevronDown className={cn("size-3 opacity-50 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-30 mt-1 w-48 rounded-lg border border-border bg-card p-1 text-xs shadow-lg shadow-black/5">
          {VERDICTS.map((k) => (
            <button
              key={k}
              type="button"
              role="menuitemradio"
              aria-checked={v === k}
              onClick={() => {
                setOpen(false);
                if (k !== v) onChange(k);
              }}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted"
            >
              <span className={cn("size-1.5 rounded-full", VERDICT_STYLE[k].dot)} />
              <span className="font-medium text-foreground/90">{VERDICT_STYLE[k].label}</span>
              {k === ai && <span className="text-[10px] text-muted-foreground">AI{score != null ? ` · ${score}` : ""}</span>}
              <span className="ml-auto flex items-center gap-1.5">
                {v === k && <Check className="size-3.5 text-foreground/70" />}
                <Kbd>{VERDICT_STYLE[k].key}</Kbd>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** A hover tooltip for icon-only buttons. Sits below its trigger. */
export function Tip({ label, hint, children, hide }: { label: string; hint?: string; children: React.ReactNode; hide?: boolean }) {
  return (
    <span className="group/tip relative inline-flex">
      {children}
      {!hide && (
        <span
          role="tooltip"
          className="pointer-events-none absolute top-full right-0 z-30 mt-1.5 flex items-center gap-1.5 rounded-md bg-zinc-900 px-2 py-1 text-[11px] font-medium whitespace-nowrap text-white opacity-0 shadow-md transition-opacity delay-0 group-hover/tip:opacity-100 group-hover/tip:delay-300"
        >
          {label}
          {hint && <kbd className="rounded bg-white/15 px-1 font-sans text-[10px] text-white/80">{hint}</kbd>}
        </span>
      )}
    </span>
  );
}

export const ICON_BUTTON =
  "inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40";

/** X's logo, for "open on X" icon buttons. */
export function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

/** LinkedIn's "in" mark, for links to someone's LinkedIn profile. */
export function LinkedInLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor">
      <path d="M20.45 20.45h-3.56v-5.57c0-1.33-.02-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45zM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.770 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0z" />
    </svg>
  );
}

/** Icon button that opens someone's X profile in a new tab. */
export function OpenOnX({ username, hint }: { username: string; hint?: string }) {
  return (
    <Tip label="Open on X" hint={hint}>
      <a href={`https://x.com/${username}`} target="_blank" rel="noreferrer" aria-label="Open on X" className={ICON_BUTTON}>
        <XLogo className="size-3.5" />
      </a>
    </Tip>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border border-border bg-muted/50 px-1 font-sans text-[10px] leading-4 text-foreground/60">{children}</kbd>;
}
