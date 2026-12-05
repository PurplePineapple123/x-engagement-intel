"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown, Loader2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover } from "./ui/popover";
import { setActiveBusinessAction } from "@/app/actions";
import type { BrandSummary } from "@/lib/brands";

/** The brand's first letter in a small square: the only mark a business has. */
export function BrandMark({ name, active, size = 20 }: { name: string; active?: boolean; size?: number }) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-[5px] font-semibold uppercase",
        active ? "bg-foreground text-background" : "bg-black/[0.06] text-foreground/70",
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.55) }}
      aria-hidden
    >
      {name.trim().charAt(0) || "?"}
    </span>
  );
}

/**
 * Which business the app is scoring leads for, in the top bar. Every lead is scored for each business
 * with an ICP, so switching is instant: it changes the fit you see, your reviews and enrichment rules.
 */
export function BrandSwitcher({ brands }: { brands: BrandSummary[] }) {
  const router = useRouter();
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [target, setTarget] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const active = brands.find((b) => b.active) ?? brands[0];
  if (!active) return null;
  const many = brands.length > 1;

  const pick = (id: number) => {
    if (id === active.id) return setOpen(false);
    setTarget(id);
    setError(null);
    start(async () => {
      const r = await setActiveBusinessAction(id);
      if (!r.ok) return setError(r.error ?? "Couldn't switch.");
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <>
      <button
        ref={anchor}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        data-brand-switcher
        className="inline-flex h-8 max-w-[150px] min-w-0 sm:max-w-[220px] shrink-0 items-center gap-2 rounded-lg border border-border bg-white pr-2 pl-1.5 text-[13px] font-medium hover:bg-muted/60"
        title={many ? "Switch business: leads are scored for each one" : "Your business"}
      >
        {pending ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : <BrandMark name={active.name} active />}
        <span className="truncate">{active.name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} align="start" role="menu" className="w-72 rounded-lg border border-border bg-card p-1 text-sm shadow-lg">
        <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">Score leads for</div>
        {brands.map((b) => (
          <button
            key={b.id}
            type="button"
            role="menuitemradio"
            aria-checked={b.active}
            disabled={pending}
            onClick={() => pick(b.id)}
            className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:bg-muted disabled:opacity-60"
          >
            {pending && target === b.id ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <BrandMark name={b.name} active={b.active} />}
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{b.name}</span>
              <span className="block text-xs text-muted-foreground">{b.scored ? `${b.qualified} qualified` : "Add an ICP to score leads"}</span>
            </span>
            {b.active && <Check className="size-4 shrink-0" />}
          </button>
        ))}
        {error && <p className="px-2.5 py-1 text-xs text-rose-700">{error}</p>}
        <div className="my-1 border-t border-border" />
        {many && (
          <p className="px-2.5 pt-1 pb-1.5 text-xs leading-relaxed text-muted-foreground">
            Your posts and leads are shared. Each lead is scored for every business with an ICP, so switching changes the fit, reviews and enrichment rules you see.
          </p>
        )}
        <Link href="/business?new=1" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-md px-2.5 py-1.5 hover:bg-muted">
          <Plus className="size-4 text-muted-foreground" />
          Add a business
        </Link>
        <Link href="/business" onClick={() => setOpen(false)} className="block rounded-md px-2.5 py-1.5 pl-[34px] hover:bg-muted">
          Edit ICPs
        </Link>
      </Popover>
    </>
  );
}
