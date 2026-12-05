"use client";

import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { LEADS, POST } from "./data";
import { Stage } from "./brand";
import { Frame, LeadRow, PostCard, QuickView, Rail, TableHead, TopBar, type EnrichStage } from "./parts";

/** Steps of the loop, in ms from its start. */
const T = { engage: 700, scan: 2600, rows: 3000, rowGap: 520, done: 6400, open: 7200, hover: 8300, press: 8900, finding: 9150, found: 10900, end: 15500 };

/**
 * The homepage's live product view: a post collects engagement, a scan finds and qualifies the
 * people, and the top lead opens in the quick view. Loops while on screen; static for reduced motion.
 */
export function HeroDemo() {
  const [t, setT] = useState(T.end - 1);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      setT((performance.now() - start) % T.end);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const e = ease((t - T.engage) / (T.scan - T.engage));
  const counts = {
    replies: Math.round(POST.replies * e),
    reposts: Math.round(POST.reposts * e),
    likes: Math.round(POST.likes * e),
    follows: Math.round(POST.follows * e),
  };
  const shown = t < T.rows ? 0 : Math.min(LEADS.length, 1 + Math.floor((t - T.rows) / T.rowGap));
  const found = t < T.scan ? 0 : t >= T.done ? 46 : Math.min(45, Math.round(46 * ((t - T.scan) / (T.done - T.scan))));
  const open = t >= T.open;
  const enrich: EnrichStage = t >= T.found ? "found" : t >= T.finding ? "finding" : t >= T.press ? "press" : t >= T.hover ? "hover" : "idle";

  const strip =
    t < T.scan ? null : t < T.done ? (
      <div className="flex items-center gap-2 border-t border-border bg-[var(--brand-soft)] px-4 py-2.5 text-[13px] sm:px-5">
        <Loader2 className="size-4 shrink-0 animate-spin text-[var(--brand)]" />
        <span className="font-semibold">Finding leads</span>
        <span className="text-muted-foreground">·</span>
        <span className="tabular-nums">
          <b className="font-semibold text-[var(--brand)]">{found}</b> <span className="text-muted-foreground">found</span>
        </span>
        <span className="hidden text-muted-foreground sm:inline">· Reading who liked, replied and reposted…</span>
      </div>
    ) : (
      <div className="flex items-center gap-2 border-t border-border bg-emerald-50/60 px-4 py-2.5 text-[13px] text-emerald-800 sm:px-5">
        <Check className="size-4" />
        <span>
          Done. Found <b className="font-semibold tabular-nums">46</b> people · <b className="font-semibold tabular-nums">9</b> qualified
        </span>
      </div>
    );

  return (
    <Frame>
      <div className="flex h-[600px] sm:h-[640px]">
        <Rail badge={t >= T.done ? "9" : undefined} />
        <div className="relative flex min-w-0 flex-1 flex-col bg-background">
          <TopBar />
          <div className="min-h-0 flex-1 overflow-hidden p-3 sm:p-5">
            <div className="mx-auto max-w-[1000px] space-y-3">
              <PostCard counts={counts} footer={strip} />
              <div className={cn("overflow-hidden rounded-lg border border-border bg-card transition-opacity duration-300", shown ? "opacity-100" : "opacity-0")}>
                <TableHead />
                {LEADS.slice(0, shown).map((r, i) => (
                  <LeadRow key={r.id} r={i === 0 && enrich !== "found" ? { ...r, email: undefined } : r} active={open && i === 0} hidePill={t < T.rows + i * T.rowGap + 260} className="animate-[site-row_0.45s_cubic-bezier(0.2,0.7,0.2,1)]" />
                ))}
              </div>
            </div>
          </div>
          {/* Quick view slides over the right side, like the app. */}
          <div
            className={cn(
              "absolute top-12 right-0 bottom-0 hidden w-[380px] border-l border-border shadow-[-8px_0_24px_-12px_rgb(0_0_0/0.18)] transition-transform duration-500 ease-[cubic-bezier(0.2,0.7,0.2,1)] lg:block",
              open ? "translate-x-0" : "translate-x-[105%]",
            )}
          >
            <QuickView r={LEADS[0]} enrich={enrich} className="h-full" />
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** Centered headline and call to action, with the live product view below. */
export function Hero({ cta }: { cta: React.ReactNode }) {
  return (
    <section className="relative isolate">
      <div aria-hidden className="absolute inset-x-0 -top-14 -z-10 h-[760px]" style={{ background: "radial-gradient(60% 70% at 50% 0%, var(--brand-soft) 0%, transparent 75%)" }} />
      <div aria-hidden className="site-grid absolute inset-x-0 -top-14 -z-10 h-[760px] [mask-image:radial-gradient(60%_75%_at_50%_0%,black,transparent_80%)]" />
      <div className="mx-auto max-w-[1040px] px-4 pt-14 text-center sm:px-8 sm:pt-24">
        <h1 className="mx-auto max-w-[900px] text-[48px] leading-[1] font-semibold tracking-[-0.04em] text-balance sm:text-[88px]">
          Find customers in your <span className="text-[var(--brand)]">X posts</span>
        </h1>
        <p className="mx-auto mt-5 max-w-[640px] text-[18px] leading-snug text-pretty text-muted-foreground sm:text-[22px]">
          See everyone who likes, replies or follows, and which of them could actually buy from you.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">{cta}</div>
      </div>
      <div className="mx-auto mt-12 max-w-[1320px] px-2 sm:mt-16 sm:px-6">
        <Stage className="px-3 pt-4 sm:px-12 sm:pt-12">
          <div className="-mb-6 sm:-mb-8">
            <HeroDemo />
          </div>
        </Stage>
      </div>
    </section>
  );
}
