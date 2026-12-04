"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Plays the landing page's preview animations once the block scrolls into view.
 * Children mark animated parts with data-rv (fade/slide in) or data-bar (bar fills), and set --i
 * for their place in the sequence. The CSS lives in globals.css and is off for reduced motion.
 */
export function Reveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          el.classList.add("in");
          io.disconnect();
        }
      },
      { threshold: 0.25 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`rv ${className}`}>
      {children}
    </div>
  );
}
