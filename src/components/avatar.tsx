/* eslint-disable @next/next/no-img-element */
export function Avatar({ src, name, size = 28 }: { src: string | null; name: string; size?: number }) {
  if (src) {
    return <img src={src} alt="" width={size} height={size} className="shrink-0 rounded-full bg-muted" style={{ width: size, height: size }} />;
  }
  const initials = name.replace(/^demo_/, "").replace(/[^a-zA-Z]/g, "").slice(0, 2).toUpperCase() || "?";
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white"
      style={{ width: size, height: size, background: `oklch(0.62 0.09 ${h})` }}
      aria-hidden
    >
      {initials}
    </div>
  );
}
