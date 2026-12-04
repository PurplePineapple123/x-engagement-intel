import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart2, Heart, MessageCircle, Play, Quote, Repeat2 } from "lucide-react";
import { tweetDate, tweetText } from "@/lib/web";
import { CategorySelect } from "@/components/category-select";
import { compact } from "@/lib/utils";
import { parseMedia } from "@/components/post-media";
import { Avatar } from "@/components/avatar";
import type { PostRow } from "@/lib/data";

/** Compact post row pieces shared by the Posts and Competitors lists. */

/** Thumbnail, two-line text, then date · stats · tag. Clicks fall through to the row link except on the tag. */
export function PostRowBody({ post: p, author, extra }: { post: PostRow; author?: { username: string; avatarUrl: string | null }; extra?: ReactNode }) {
  const media = parseMedia(p.media);
  const first = media[0];
  const text = tweetText(p.text);
  return (
    <div className="pointer-events-none relative z-10 flex min-w-0 flex-1 items-center gap-3.5 [&_a]:pointer-events-auto [&_select]:pointer-events-auto">
      <div className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-muted">
        {first ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={first.url} alt="" loading="lazy" className="size-full object-cover" />
            {first.type !== "photo" && (
              <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                <Play className="size-4 fill-white text-white" />
              </span>
            )}
            {media.length > 1 && (
              <span className="absolute bottom-1 right-1 rounded bg-black/60 px-1 text-[10px] font-medium leading-4 text-white">+{media.length - 1}</span>
            )}
          </>
        ) : (
          <span className="flex size-full items-center justify-center text-muted-foreground/50">
            <Quote className="size-5" />
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {author && (
          <div className="mb-0.5 flex items-center gap-1.5 text-[12px] font-medium text-foreground">
            <Avatar src={author.avatarUrl} name={author.username} size={16} />@{author.username}
          </div>
        )}
        <p className="line-clamp-2 min-h-10 text-[14px] leading-5 text-foreground" title={text}>
          {text || <span className="text-muted-foreground">(no text)</span>}
        </p>
        <div className="mt-1.5 flex items-center gap-3.5 text-[12px] text-muted-foreground">
          {p.source === "live" && p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" className="w-14 shrink-0 hover:text-foreground hover:underline" title={`${new Date(p.created_at).toLocaleString()} · open on X`}>
              {tweetDate(p.created_at)}
            </a>
          ) : (
            <span className="w-14 shrink-0">{tweetDate(p.created_at)}</span>
          )}
          <Stat icon={MessageCircle} n={p.replies} title="Replies" />
          <Stat icon={Repeat2} n={p.reposts + p.quotes} title="Reposts and quotes" />
          <Stat icon={Heart} n={p.likes} title="Likes" />
          <Stat icon={BarChart2} n={p.impressions} title="Views" />
          {extra !== undefined ? (
            extra
          ) : (
            <span className="ml-1 hidden sm:inline">
              <CategorySelect postId={p.id} value={p.category} />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Qualified / maybe pills and the scanned count, or a quiet "Not scanned". */
export function LeadResults({ post: p, href }: { post: PostRow; href: string }) {
  if (!p.engagement_fetched_at) return <span className="text-[12px] text-muted-foreground/70">Not scanned</span>;
  return (
    <Link href={href} className="block space-y-1 rounded-md hover:opacity-80">
      <div className="flex items-center gap-1">
        <span
          className={p.qualified > 0 ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"}
          title="Qualified"
        >
          <span className={p.qualified > 0 ? "size-1.5 rounded-full bg-emerald-500" : "size-1.5 rounded-full bg-muted-foreground/40"} />
          <span className="tabular-nums">{p.qualified}</span> qualified
        </span>
        <span
          className={p.maybe > 0 ? "inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"}
          title="Maybe"
        >
          <span className={p.maybe > 0 ? "size-1.5 rounded-full bg-amber-400" : "size-1.5 rounded-full bg-muted-foreground/40"} />
          <span className="tabular-nums">{p.maybe}</span> maybe
        </span>
      </div>
      <div className="text-[11px] text-muted-foreground">
        of <span className="tabular-nums">{p.accessible}</span> {p.accessible === 1 ? "person" : "people"}
        {p.monitor ? <span title="Auto-monitor is on"> · auto</span> : null}
      </div>
    </Link>
  );
}

function Stat({ icon: Icon, n, title }: { icon: typeof Heart; n: number | null; title: string }) {
  return (
    <span className="inline-flex w-12 shrink-0 items-center gap-1" title={title}>
      <Icon className="size-3.5" />
      <span className="tabular-nums">{compact(n)}</span>
    </span>
  );
}
