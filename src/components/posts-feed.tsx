"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart2, Heart, MessageCircle, Repeat2, Search, X } from "lucide-react";
import type { PostMedia } from "@/lib/platforms/types";
import { tweetDate, tweetText } from "@/lib/web";
import { compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { MediaGrid, RichText } from "./x-post-card";
import { CategorySelect } from "./category-select";
import { AnalyzeButton, type Estimate } from "./analyze-button";

export interface FeedPost {
  id: string;
  text: string;
  url: string | null;
  createdAt: string;
  media: PostMedia[];
  category: string | null;
  replies: number;
  reposts: number;
  likes: number;
  views: number | null;
  scanned: boolean;
  qualified: number;
  maybe: number;
  people: number;
  monitor: boolean;
  source: "live" | "synthetic";
  estimate: Estimate;
  aiEstimate: number | null;
  blockedReason: string | null;
}

const PAGE = 15;
/** Over this many characters a post starts collapsed with "Show more", like X. */
const LONG = 420;

/** The post a quote tweet points at, from the trailing status link X appends. */
function quotedFrom(raw: string): { handle: string; url: string } | null {
  const m = raw.match(/https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(\w+)\/status\/(\d+)\S*\s*$/);
  return m ? { handle: m[1], url: `https://x.com/${m[1]}/status/${m[2]}` } : null;
}

function Stat({ icon: Icon, n, title, hover }: { icon: typeof Heart; n: number | null; title: string; hover: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${hover}`} title={title}>
      <Icon className="size-[18px]" />
      <span className="text-[13px] tabular-nums">{n == null ? "" : compact(n)}</span>
    </span>
  );
}

function LeadStrip({ p, remaining }: { p: FeedPost; remaining: number }) {
  return (
    <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 py-1.5 pr-1.5 pl-3">
      {p.scanned ? (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[13px]">
          <span className={p.qualified ? "inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 ring-1 ring-emerald-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground"}>
            <span className={p.qualified ? "size-1.5 rounded-full bg-emerald-500" : "size-1.5 rounded-full bg-muted-foreground/40"} />
            {p.qualified} qualified
          </span>
          <span className={p.maybe ? "inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700 ring-1 ring-amber-200" : "inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground"}>
            <span className={p.maybe ? "size-1.5 rounded-full bg-amber-400" : "size-1.5 rounded-full bg-muted-foreground/40"} />
            {p.maybe} maybe
          </span>
          <span className="text-muted-foreground">
            of {p.people} {p.people === 1 ? "person" : "people"}
            {p.monitor ? " · auto-refresh on" : ""}
          </span>
        </div>
      ) : (
        <span className="text-[13px] text-muted-foreground">Not scanned yet</span>
      )}
      <div className="shrink-0">
        <AnalyzeButton
          compact
          postId={p.id}
          analysed={p.scanned}
          mode={p.source}
          estimate={p.estimate}
          aiEstimate={p.aiEstimate}
          remaining={remaining}
          blockedReason={p.blockedReason}
        />
      </div>
    </div>
  );
}

function FeedItem({ p, author, remaining, query }: { p: FeedPost; author: { name: string | null; username: string; avatarUrl: string | null }; remaining: number; query: string }) {
  const router = useRouter();
  const text = tweetText(p.text);
  const quoted = quotedFrom(p.text);
  const [open, setOpen] = useState(text.length <= LONG || Boolean(query));
  const href = `/posts/${encodeURIComponent(p.id)}`;
  return (
    <article
      onClick={(e) => {
        // Like X: the whole post opens it, except links, buttons, the tag and text being selected.
        if ((e.target as HTMLElement).closest("a,button,select,input,[data-no-open]") || window.getSelection()?.toString()) return;
        if (e.metaKey || e.ctrlKey) window.open(href, "_blank");
        else router.push(href);
      }}
      className="flex cursor-pointer gap-3 border-b border-border px-4 pt-3 pb-3 transition-colors hover:bg-muted/40"
    >
      <Avatar src={author.avatarUrl} name={author.username} size={40} />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1 text-[15px] leading-5">
          <span className="truncate font-bold">{author.name ?? author.username}</span>
          <span className="truncate text-muted-foreground">@{author.username}</span>
          <span className="text-muted-foreground">·</span>
          {p.url ? (
            <a href={p.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted-foreground hover:underline" title={`${new Date(p.createdAt).toLocaleString()} · open on X`}>
              {tweetDate(p.createdAt)}
            </a>
          ) : (
            <span className="shrink-0 text-muted-foreground">{tweetDate(p.createdAt)}</span>
          )}
          <span className="ml-auto shrink-0" data-no-open>
            <CategorySelect postId={p.id} value={p.category} />
          </span>
        </div>
        {text && (
          <p className={`mt-0.5 text-[15px] leading-5 break-words whitespace-pre-line ${open ? "" : "line-clamp-6"}`}>
            <RichText text={text} />
          </p>
        )}
        {!open && (
          <button type="button" onClick={() => setOpen(true)} className="mt-0.5 text-[15px] text-sky-600 hover:underline">
            Show more
          </button>
        )}
        {quoted && (
          <a href={quoted.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">
            <Repeat2 className="size-3.5" />
            Quoting <span className="font-medium text-foreground">@{quoted.handle}</span>
          </a>
        )}
        {p.media.length > 0 && <MediaGrid media={p.media} href={p.url ?? "#"} compact />}
        <div className="mt-2.5 flex max-w-[425px] items-center justify-between text-muted-foreground">
          <Stat icon={MessageCircle} n={p.replies} title="Replies" hover="hover:text-sky-600" />
          <Stat icon={Repeat2} n={p.reposts} title="Reposts and quotes" hover="hover:text-emerald-600" />
          <Stat icon={Heart} n={p.likes} title="Likes" hover="hover:text-pink-600" />
          <Stat icon={BarChart2} n={p.views} title="Views" hover="hover:text-sky-600" />
        </div>
        <div data-no-open className="cursor-default">
          <LeadStrip p={p} remaining={remaining} />
        </div>
      </div>
    </article>
  );
}

/**
 * Your posts as an X timeline: full text, real media only, the X action row,
 * and a lead strip under each post. Search filters as you type; more posts load as you scroll.
 */
export function PostsFeed({
  posts,
  author,
  remaining,
  initialQuery,
  emptyText,
  footer,
}: {
  posts: FeedPost[];
  author: { name: string | null; username: string; avatarUrl: string | null };
  remaining: number;
  initialQuery: string;
  emptyText: string;
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = useState(initialQuery);
  const [count, setCount] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? posts.filter((p) => tweetText(p.text).toLowerCase().includes(q)) : posts), [posts, q]);

  // Keep the search in the URL (without a server round trip) so Back and reload keep it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (q) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [q, query]);

  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => entries[0].isIntersecting && setCount((c) => c + PAGE), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [shown.length]);

  return (
    <div>
      <div className="sticky top-0 z-20 border-b border-border bg-card/90 px-4 py-2.5 backdrop-blur">
        <label className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3.5 size-4 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setCount(PAGE);
            }}
            placeholder="Search your posts"
            aria-label="Search your posts"
            className="h-10 w-full rounded-full border border-transparent bg-muted pr-9 pl-10 text-[15px] outline-none placeholder:text-muted-foreground focus:border-sky-500 focus:bg-card"
          />
          {query && (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2.5 rounded-full bg-foreground/80 p-0.5 text-background">
              <X className="size-3.5" />
            </button>
          )}
        </label>
        {q && (
          <div className="mt-1.5 px-1 text-xs text-muted-foreground">
            {shown.length} {shown.length === 1 ? "post matches" : "posts match"} &ldquo;{query.trim()}&rdquo;
          </div>
        )}
      </div>

      {shown.slice(0, count).map((p) => (
        <FeedItem key={p.id} p={p} author={author} remaining={remaining} query={q} />
      ))}

      {shown.length === 0 && <div className="px-4 py-14 text-center text-sm text-muted-foreground">{q ? `No posts match "${query.trim()}".` : emptyText}</div>}

      {count < shown.length ? (
        <div ref={sentinel} className="py-6 text-center">
          <Link href="#" onClick={(e) => (e.preventDefault(), setCount((c) => c + PAGE))} className="text-sm text-sky-600 hover:underline">
            Show more posts
          </Link>
        </div>
      ) : (
        shown.length > 0 && <div className="px-4 py-6">{footer}</div>
      )}
    </div>
  );
}
