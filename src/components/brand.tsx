import { MessageCircle, Sparkles, UserPlus } from "lucide-react";

/** Brand pieces shared by the landing and sign-in pages. */

export function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function Mark() {
  return (
    <div className="flex items-center gap-2">
      <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background">
        <Sparkles className="size-4" />
      </div>
      <span className="text-[15px] font-semibold tracking-tight">Engagement Intel</span>
    </div>
  );
}

/** A floating "lead found" notice over the art, in the app's own pill styles. */
export function LeadToast() {
  return (
    <div className="w-full max-w-sm rounded-2xl bg-white/90 p-3 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.5)] ring-1 ring-white/40 backdrop-blur-md">
      <div className="flex items-start gap-3">
        <SampleAvatar className="size-12 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 text-[13px] leading-tight">
              <div className="truncate">
                <span className="font-semibold">Jordan Reyes</span>
                <span className="text-muted-foreground"> @jordanreyes · 2h</span>
              </div>
              <div className="truncate text-[12px] text-muted-foreground">Head of Growth · B2B SaaS</div>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 ring-inset">
              Qualified 94
            </span>
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-foreground/80">Replied asking how you priced it. Runs outbound and is hiring SDRs.</p>
          <div className="mt-1.5 flex gap-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200 ring-inset">
              <MessageCircle className="size-2.5" />
              Replied
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">
              <UserPlus className="size-2.5" />
              Followed you
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** A fictional example person, drawn in the same pixel-art style as the sign-in scene. */
const AVATAR_PIXELS = [
  "................",
  ".....HHHHHH.....",
  "....HHHHHHHH....",
  "...HHhhhHHHHH...",
  "...HHHHSSSSHH...",
  "...HHSSSSSSSH...",
  "..sHSSSSSSSSHs..",
  "..sSSSESSESSSs..",
  "...SSSSSSSSSS...",
  "...SSSSSnSSSS...",
  "....SSSMMMSS....",
  ".....sSSSSs.....",
  "......ssss......",
  "...BBBWssWBBB...",
  "..BBBBBWWBBBBB..",
  ".BBBbBBBBBBbBBB."
];
const AVATAR_COLORS: Record<string, string> = {
  H: "#2b1d16",
  h: "#5a3a2a",
  S: "#e6b08a",
  s: "#c98f6b",
  n: "#c98f6b",
  E: "#1b152b",
  M: "#a8435a",
  B: "#2f2c66",
  b: "#1f2150",
  W: "#eadfcb",
};
const AVATAR_SKY = ["#2f2c66", "#4a3a7c", "#6d4a88", "#965a8c", "#c06f86", "#e48d7c", "#f5b07e", "#fbd194"];

function SampleAvatar({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className={className} shapeRendering="crispEdges">
      {AVATAR_PIXELS.map((row, y) =>
        row.split("").map((ch, x) => (
          <rect key={`${x}-${y}`} x={x} y={y} width="1.02" height="1.02" fill={AVATAR_COLORS[ch] ?? AVATAR_SKY[Math.min(AVATAR_SKY.length - 1, Math.floor(((y + ((x + y) % 2) * 0.5) / 16) * AVATAR_SKY.length))]} />
        )),
      )}
    </svg>
  );
}
