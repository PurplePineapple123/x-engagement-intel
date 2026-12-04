import { BarChart2, ExternalLink, Heart, MessageCircle, Play, Quote, Repeat2 } from "lucide-react";
import type { PostMedia } from "@/lib/platforms/types";
import { Avatar } from "./avatar";
import { compact } from "@/lib/utils";

/** Post text with links, @handles and #tags in X blue. */
export function RichText({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+|@[A-Za-z0-9_]{1,15}|#\w+)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (/^https?:\/\//.test(p)) {
          // Trailing punctuation ("site.com:" or "site.com).") is prose, not part of the link.
          const [, url, tail] = p.match(/^(.*?)([.,:;!?)\]'"]*)$/) ?? [p, p, ""];
          return (
            <span key={i}>
              <a href={url} target="_blank" rel="noreferrer nofollow" className="text-sky-600 hover:underline">
                {url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
              </a>
              {tail}
            </span>
          );
        }
        if (/^@\w/.test(p))
          return (
            <a key={i} href={`https://x.com/${p.slice(1)}`} target="_blank" rel="noreferrer" className="text-sky-600 hover:underline">
              {p}
            </a>
          );
        if (/^#\w/.test(p))
          return (
            <a key={i} href={`https://x.com/hashtag/${p.slice(1)}`} target="_blank" rel="noreferrer" className="text-sky-600 hover:underline">
              {p}
            </a>
          );
        return <span key={i}>{p}</span>;
      })}
    </>
  );
}

export function MediaGrid({ media, href, compact }: { media: PostMedia[]; href: string; compact?: boolean }) {
  const maxH = compact ? "max-h-[260px]" : "max-h-[420px]";
  const shown = media.slice(0, 4);
  if (!shown.length) return null;
  const cols = shown.length === 1 ? "grid-cols-1" : "grid-cols-2";
  return (
    <a href={href} target="_blank" rel="noreferrer" className={`mt-3 grid ${cols} gap-0.5 overflow-hidden rounded-2xl border border-border`}>
      {shown.map((m, i) => (
        <div
          key={`${i}-${m.url}`}
          className={`relative bg-muted ${shown.length === 1 ? maxH : compact ? "aspect-[16/10]" : "aspect-[4/3]"} ${shown.length === 3 && i === 0 ? "row-span-2 aspect-auto" : ""}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.url} alt="" loading="lazy" className={`size-full ${shown.length === 1 ? maxH : ""} object-cover`} />
          {m.type !== "photo" && (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-12 items-center justify-center rounded-full bg-sky-500/90">
                <Play className="ml-0.5 size-5 fill-white text-white" />
              </span>
            </span>
          )}
        </div>
      ))}
    </a>
  );
}

/** Your post, laid out the way X shows it. */
export function XPostCard(props: {
  author: { name: string | null; username: string; avatarUrl: string | null };
  text: string;
  media: PostMedia[];
  createdAt: string;
  url: string;
  live: boolean;
  views: number | null;
  stats: { key: string; total: number; title?: string }[];
  /** Tighter type and media for the post page header. */
  compact?: boolean;
}) {
  const when = new Date(props.createdAt);
  const time = when.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const date = when.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const icons: Record<string, typeof Heart> = { reply: MessageCircle, repost: Repeat2, like: Heart, quote: Quote };
  const hover: Record<string, string> = {
    reply: "hover:text-sky-600",
    repost: "hover:text-emerald-600",
    like: "hover:text-rose-600",
    quote: "hover:text-violet-600",
  };
  const order = ["reply", "repost", "like", "quote"];
  const stats = order.map((k) => props.stats.find((s) => s.key === k)).filter((s): s is NonNullable<typeof s> => Boolean(s));
  return (
    <article className={props.compact ? "w-full" : "w-full max-w-[598px]"}>
      <header className="flex items-center gap-3">
        <Avatar src={props.author.avatarUrl} name={props.author.username} size={44} />
        <div className="min-w-0 flex-1 leading-tight">
          <div className="truncate font-bold">{props.author.name ?? props.author.username}</div>
          <div className="truncate text-sm text-muted-foreground">@{props.author.username}</div>
        </div>
        {props.live && (
          <a href={props.url} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground" title="View on X">
            <span className="text-lg font-semibold">𝕏</span>
          </a>
        )}
      </header>
      <p className={`mt-3 ${props.compact ? "text-[15px] leading-normal" : "text-[17px] leading-relaxed"} break-words whitespace-pre-line`}>
        <RichText text={props.text} />
      </p>
      <MediaGrid media={props.media} href={props.url} compact={props.compact} />
      <div className="mt-3 flex flex-wrap items-center gap-1 text-[15px] text-muted-foreground">
        <span>{time}</span>·<span>{date}</span>
        {props.views != null && (
          <>
            ·<span className="font-semibold text-foreground">{compact(props.views)}</span>
            <span>Views</span>
          </>
        )}
      </div>
      <div className="mt-3.5 flex items-center justify-between border-t border-border pt-3.5 text-sm text-muted-foreground">
        {stats.map((s) => {
          const Icon = icons[s.key];
          return (
            <span key={s.key} className={`inline-flex items-center gap-1.5 ${hover[s.key]}`} title={s.title}>
              <Icon className="size-[18px]" />
              <span className="tabular-nums">{compact(s.total)}</span>
            </span>
          );
        })}
        <span className="inline-flex items-center gap-1.5" title="Views">
          <BarChart2 className="size-[18px]" />
          <span className="tabular-nums">{compact(props.views)}</span>
        </span>
        {props.live && (
          <a href={props.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground">
            Open <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
    </article>
  );
}
