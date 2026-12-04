import { Play } from "lucide-react";
import type { PostMedia } from "@/lib/platforms/types";
import { cn } from "@/lib/utils";

export function parseMedia(raw: string | null): PostMedia[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((m) => m && typeof m.url === "string") : [];
  } catch {
    return [];
  }
}

/** Small thumbnails of a post's photos / video frames. Images load straight from X's CDN. */
export function PostThumbs({ media, size = 56, max = 4, className }: { media: PostMedia[]; size?: number; max?: number; className?: string }) {
  if (!media.length) return null;
  const shown = media.slice(0, max);
  return (
    <div className={cn("flex shrink-0 gap-1.5", className)}>
      {shown.map((m, i) => (
        <div key={`${i}-${m.url}`} className="relative overflow-hidden rounded-lg border border-border bg-muted" style={{ width: size, height: size }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.url} alt="" loading="lazy" className="size-full object-cover" />
          {m.type !== "photo" && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
              <Play className="size-4 fill-white text-white" />
            </span>
          )}
          {i === shown.length - 1 && media.length > max && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/45 text-xs font-medium text-white">+{media.length - max}</span>
          )}
        </div>
      ))}
    </div>
  );
}
