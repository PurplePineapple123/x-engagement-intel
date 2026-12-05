"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const DELAY = 100;
const GAP = 6;
const EDGE = 8;

/** Icon-only controls (no visible text) and anything marked data-tip get the fast tooltip. */
function tipTarget(start: EventTarget | null): HTMLElement | null {
  const el = start instanceof Element ? start.closest<HTMLElement>("[data-tip], button[title], a[title], [role=button][title]") : null;
  if (!el) return null;
  if (el.dataset.tip) return el;
  return el.textContent?.trim() ? null : el;
}

/**
 * One app-wide tooltip for icon-only buttons: shows after 100ms instead of the browser's slow native title,
 * rendered in document.body so no table or card can clip it. It reads the element's title (moved to data-tip
 * while hovered, so the native one never shows) or data-tip.
 */
export function FastTooltips() {
  const [tip, setTip] = useState<{ text: string; top: number; left: number; below: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<HTMLElement | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const restore = () => {
      const el = current.current;
      if (el?.dataset.tipTitle) {
        el.setAttribute("title", el.dataset.tipTitle);
        delete el.dataset.tipTitle;
      }
      current.current = null;
    };
    const hide = () => {
      if (timer.current) clearTimeout(timer.current);
      restore();
      setTip(null);
    };
    const over = (e: MouseEvent) => {
      const el = tipTarget(e.target);
      if (el === current.current) return;
      hide();
      if (!el) return;
      const title = el.getAttribute("title");
      if (title) {
        el.dataset.tipTitle = title;
        el.removeAttribute("title");
      }
      const text = el.dataset.tip || title;
      if (!text) return;
      current.current = el;
      timer.current = setTimeout(() => {
        if (!el.isConnected) return;
        const r = el.getBoundingClientRect();
        const below = r.top < 40;
        setTip({ text, top: below ? r.bottom + GAP : r.top - GAP, left: r.left + r.width / 2, below });
      }, DELAY);
    };
    document.addEventListener("mouseover", over);
    document.addEventListener("mousedown", hide, true);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      document.removeEventListener("mouseover", over);
      document.removeEventListener("mousedown", hide, true);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
      hide();
    };
  }, []);

  // Keep the bubble inside the viewport once its width is known.
  const [shift, setShift] = useState(0);
  useEffect(() => {
    if (!tip || !box.current) return setShift(0);
    const w = box.current.offsetWidth;
    const left = tip.left - w / 2;
    setShift(left < EDGE ? EDGE - left : left + w > window.innerWidth - EDGE ? window.innerWidth - EDGE - (left + w) : 0);
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={box}
      role="tooltip"
      style={{ top: tip.top, left: tip.left + shift, transform: `translate(-50%, ${tip.below ? "0" : "-100%"})` }}
      className="pointer-events-none fixed z-[100] w-max max-w-72 rounded-md bg-zinc-900 px-2 py-1 text-[11px] leading-snug font-medium text-white shadow-md whitespace-pre-line"
    >
      {tip.text}
    </div>,
    document.body,
  );
}
