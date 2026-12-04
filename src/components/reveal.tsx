"use client";

import { useEffect, useRef, type ReactNode } from "react";

const HOLD_MS = 9000; // how long a finished preview rests before it replays
const RESET_MS = 650; // how long the quick fade-out takes before the replay

/**
 * Plays the landing page's preview animations when the block scrolls into view, replays them each
 * time it comes back into view, and loops them while it stays on screen so a preview never looks
 * frozen. Children mark animated parts with data-rv (fade/slide in), data-pop (pop in), data-bar
 * (bar fills), data-pending/data-done (spinner turns into a check) and data-count (the number in
 * its text counts up), and set --i for their place in the sequence. The CSS lives in globals.css;
 * reduced motion shows everything at rest and never loops.
 */
export function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      el.classList.add("in");
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frames: number[] = [];

    const countUp = () => {
      frames.forEach(cancelAnimationFrame);
      frames = [];
      el.querySelectorAll<HTMLElement>("[data-count]").forEach((n) => {
        const full = (n.dataset.text ??= n.textContent ?? "");
        const m = full.match(/^(\D*)([\d,]+)(.*)$/);
        if (!m) return;
        const [, pre, digits, post] = m;
        const to = Number(digits.replace(/,/g, ""));
        const delay = Number(getComputedStyle(n).getPropertyValue("--i") || 0) * 140 + 200;
        const dur = 1100;
        let start = 0;
        n.textContent = `${pre}0${post}`;
        const tick = (t: number) => {
          if (!start) start = t + delay;
          const p = Math.min(1, Math.max(0, (t - start) / dur));
          const v = Math.round(to * (1 - Math.pow(1 - p, 3)));
          n.textContent = `${pre}${v.toLocaleString("en-US")}${post}`;
          if (p < 1) frames.push(requestAnimationFrame(tick));
        };
        frames.push(requestAnimationFrame(tick));
      });
    };

    const play = () => {
      clearTimeout(timer);
      el.classList.add("in");
      countUp();
      timer = setTimeout(replay, HOLD_MS);
    };
    const replay = () => {
      el.classList.remove("in");
      timer = setTimeout(play, RESET_MS);
    };
    const stop = () => {
      clearTimeout(timer);
      el.classList.remove("in");
    };

    const io = new IntersectionObserver(
      ([e]) => {
        if (e.intersectionRatio >= 0.25) {
          if (!el.classList.contains("in")) play();
        } else if (!e.isIntersecting) stop();
      },
      { threshold: [0, 0.25] },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      clearTimeout(timer);
      frames.forEach(cancelAnimationFrame);
    };
  }, []);
  return (
    <div ref={ref} className={`rv ${className}`}>
      {children}
    </div>
  );
}
