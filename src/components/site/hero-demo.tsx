"use client";

import { Check, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { LEADS, POST } from "./data";
import { Stage } from "./brand";
import { Frame, LeadRow, PostCard, QuickView, Rail, TableHead, TopBar } from "./parts";

/** Steps of the loop, in ms from its start. */
const T = { engage: 700, scan: 2600, rows: 3000, rowGap: 520, done: 6400, open: 7200, end: 13500 };

export const STEPS = ["You post on X", "People like, reply, repost and follow", "Each one is checked against your ideal customer", "You get a list of warm leads to contact"];

/**
 * The homepage's live product view: a post collects engagement, a scan finds and qualifies the
 * people, and the top lead opens in the quick view. Loops while on screen; static for reduced motion.
 */
export function HeroDemo({ onStep }: { onStep?: (i: number) => void }) {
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

  const step = t < T.engage ? 0 : t < T.scan ? 1 : t < T.done ? 2 : 3;
  useEffect(() => onStep?.(step), [step, onStep]);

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
                  <LeadRow key={r.id} r={r} active={open && i === 0} hidePill={t < T.rows + i * T.rowGap + 260} className="animate-[site-row_0.45s_cubic-bezier(0.2,0.7,0.2,1)]" />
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
            <QuickView r={LEADS[0]} className="h-full" />
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** Headline, call to action and the four steps, which light up in time with the product view below. */
export function Hero({ cta }: { cta: React.ReactNode }) {
  const [step, setStep] = useState(3);
  return (
    <section className="relative isolate">
      <div aria-hidden className="absolute inset-x-0 -top-14 -z-10 h-[760px]" style={{ background: "radial-gradient(55% 70% at 85% 0%, var(--brand-soft) 0%, transparent 70%), radial-gradient(40% 50% at 5% 10%, var(--brand-soft) 0%, transparent 70%)" }} />
      <div aria-hidden className="site-grid absolute inset-x-0 -top-14 -z-10 h-[760px] [mask-image:radial-gradient(70%_80%_at_70%_0%,black,transparent_75%)]" />
      <div className="mx-auto max-w-[1200px] px-4 pt-10 sm:px-8 sm:pt-16">
      <div className="grid items-end gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        <div>
          <h1 className="text-[44px] leading-[1.02] font-semibold tracking-[-0.035em] text-balance sm:text-[60px]">
            Find customers in your <span className="text-[var(--brand)]">X posts</span>
          </h1>
          <p className="mt-5 max-w-[520px] text-[17px] leading-relaxed text-pretty text-muted-foreground">
            Everyone who likes, replies, reposts or follows you, checked against your ideal customer. You get the short list worth contacting.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-2">{cta}</div>
        </div>
        <ol className="overflow-hidden rounded-xl border border-border bg-card text-[14px] shadow-[0_12px_32px_-16px_rgb(0_0_0/0.18)]">
          {STEPS.map((s, i) => (
            <li
              key={s}
              className={cn(
                "flex items-center gap-3 border-b border-border/70 px-4 py-3 transition-colors duration-300 last:border-b-0",
                i === step ? "bg-[var(--brand-soft)] text-foreground shadow-[inset_2px_0_0_var(--brand)]" : i < step ? "text-foreground" : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-md border text-[11px] font-semibold tabular-nums transition-colors duration-300",
                  i < step ? "border-[var(--brand)] bg-[var(--brand)] text-white" : i === step ? "border-[var(--brand)] text-[var(--brand)]" : "border-border",
                )}
              >
                {i < step ? <Check className="size-3" strokeWidth={3} /> : i + 1}
              </span>
              <span className={cn(i === step && "font-medium")}>{s}</span>
            </li>
          ))}
        </ol>
      </div>
      </div>
      <div className="mx-auto mt-10 max-w-[1320px] px-2 sm:mt-14 sm:px-6">
        <Stage className="px-3 pt-4 sm:px-12 sm:pt-12">
          <div className="-mb-6 sm:-mb-8">
            <HeroDemo onStep={setStep} />
          </div>
        </Stage>
      </div>
    </section>
  );
}
