import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * One brand colour for the site, set as CSS variables on the page root. "blue" grows out of the
 * dashboard's own New blue; the others exist only to compare in the mock.
 */
export const BRANDS = {
  blue: { brand: "#1f6feb", deep: "#06265e", mid: "#1559d6", glow: "#4f95ff", soft: "#eef4ff", line: "rgb(31 111 235 / 0.16)" },
  indigo: { brand: "#5546ef", deep: "#1a1554", mid: "#4335d6", glow: "#8b80ff", soft: "#f1efff", line: "rgb(85 70 239 / 0.16)" },
  ink: { brand: "#2f6ff0", deep: "#0c0f16", mid: "#1b2233", glow: "#3d6fd9", soft: "#f0f4fb", line: "rgb(47 111 240 / 0.16)" },
} as const;
export type BrandName = keyof typeof BRANDS;

export function brandVars(name: BrandName): CSSProperties {
  const b = BRANDS[name];
  return {
    "--brand": b.brand,
    "--brand-deep": b.deep,
    "--brand-mid": b.mid,
    "--brand-glow": b.glow,
    "--brand-soft": b.soft,
    "--brand-line": b.line,
  } as CSSProperties;
}

/** The mark: a post's crowd narrowing to a short list, with the New dot on the top lead. */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={cn("shrink-0", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="var(--brand)" />
      <rect x="7" y="9" width="18" height="3.2" rx="1.6" fill="white" opacity="0.45" />
      <rect x="7" y="14.4" width="13" height="3.2" rx="1.6" fill="white" opacity="0.7" />
      <rect x="7" y="19.8" width="8" height="3.2" rx="1.6" fill="white" />
      <circle cx="21.2" cy="21.4" r="2.6" fill="white" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <BrandMark size={28} />
      <span className="text-[15px] font-semibold tracking-[-0.01em]">Engagement Intel</span>
    </span>
  );
}

/**
 * A deep brand-coloured stage for product views: one hue, a fine grid like the dashboard's tables,
 * and a single soft light from the top. Children sit on top.
 */
export function Stage({ children, className, glow = "top" }: { children: ReactNode; className?: string; glow?: "top" | "right" }) {
  return (
    <div className={cn("relative isolate overflow-hidden rounded-[20px] bg-[var(--brand-deep)]", className)}>
      <div
        aria-hidden
        className="absolute inset-0 -z-10"
        style={{
          background:
            glow === "top"
              ? "radial-gradient(70% 60% at 50% -10%, var(--brand-glow) 0%, var(--brand-mid) 38%, transparent 75%)"
              : "radial-gradient(60% 90% at 100% 0%, var(--brand-glow) 0%, var(--brand-mid) 35%, transparent 75%)",
        }}
      />
      <div aria-hidden className="site-grid-dark absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
      {children}
    </div>
  );
}

/** A light brand-tinted stage for the smaller product views. */
export function SoftStage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("relative isolate overflow-hidden rounded-[20px] bg-[var(--brand-soft)] p-4 sm:p-8", className)}>
      <div aria-hidden className="site-grid absolute inset-0 -z-10 [mask-image:radial-gradient(80%_80%_at_50%_40%,black,transparent)]" />
      {children}
    </div>
  );
}

/** A small icon tile that heads a section. */
export function IconTile({ children, dark }: { children: ReactNode; dark?: boolean }) {
  return (
    <span className={cn("grid size-9 place-items-center rounded-lg text-white [&_svg]:size-[18px]", dark ? "bg-white/12 ring-1 ring-white/20" : "bg-[var(--brand)] shadow-[0_4px_12px_-4px_var(--brand)]")}>
      {children}
    </span>
  );
}
