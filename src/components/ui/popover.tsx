"use client";

import { useLayoutEffect, useRef, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const GAP = 8;
const EDGE = 8;
/** Measured and placed before paint; hidden until then so it never flashes at the corner. */
const HIDDEN = { top: 0, left: 0, visibility: "hidden" } as const;
const noop = () => () => {};
/** False during server render and hydration, true after: a panel that starts open (e.g. ?scan=1) mounts without a mismatch. */
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

/**
 * A panel anchored to a trigger, rendered in document.body so no card, sticky bar,
 * drawer or overflow rule can clip it or paint over it. It opens below the trigger,
 * flips above when there isn't room, stays inside the viewport on narrow screens,
 * follows the trigger on scroll and resize, and closes on click outside or Esc.
 */
export function Popover(props: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  /** Which trigger edge the panel lines up with. */
  align?: "start" | "end";
  className?: string;
  role?: string;
  children: ReactNode;
}) {
  const { anchor, open, onClose, align = "end" } = props;
  const panel = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();

  useLayoutEffect(() => {
    if (!open || !hydrated) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const w = Math.min(p.offsetWidth, vw - EDGE * 2);
      const h = p.scrollHeight;
      const below = vh - a.bottom - GAP - EDGE;
      const above = a.top - GAP - EDGE;
      const up = h > below && above > below;
      const room = up ? above : below;
      const top = up ? a.top - GAP - Math.min(h, room) : a.bottom + GAP;
      const want = align === "end" ? a.right - w : a.left;
      const left = Math.max(EDGE, Math.min(want, vw - EDGE - w));
      // Written straight to the DOM: it runs on every scroll frame and needs no re-render.
      Object.assign(p.style, { top: `${top}px`, left: `${left}px`, maxHeight: `${Math.max(120, room)}px`, visibility: "visible" });
    };
    // Capture phase, so Esc closes only this panel and not a drawer or dialog behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    place();
    // Follow the trigger when it moves (scroll, resize) or the panel's content changes size.
    const ro = new ResizeObserver(place);
    if (panel.current) ro.observe(panel.current);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.addEventListener("keydown", onKey, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open, hydrated, anchor, align, onClose]);

  if (!open || !hydrated) return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-[60]" onClick={onClose} aria-hidden />
      <div
        ref={panel}
        role={props.role}
        style={HIDDEN}
        className={cn("fixed z-[61] max-w-[calc(100vw-16px)] overflow-y-auto", props.className)}
      >
        {props.children}
      </div>
    </>,
    document.body,
  );
}
