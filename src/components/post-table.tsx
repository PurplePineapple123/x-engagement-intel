"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SortHead, nextSort, type SortDir } from "./ui/sort-head";
import { Play, RefreshCw } from "lucide-react";
import type { PostMedia } from "@/lib/platforms/types";
import { tweetDate, tweetText } from "@/lib/web";
import { compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { CategorySelect } from "./category-select";
import { AnalyzeButton, type Estimate } from "./analyze-button";

/** One post row, for your posts and competitors' posts alike. */
export interface TablePost {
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
  author: { username: string; avatarUrl: string | null };
  /** Competitor posts: plenty of fresh replies and quotes, worth scanning. */
  highSignal?: boolean;
  /** Competitor posts first found by the latest refresh. */
  fresh?: boolean;
}

/** Post, tag, four X numbers, three lead numbers, the scan action. Phones get the post and the action. */
const COLS = "grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_52px_60px_48px_56px_48px_68px_48px_148px]";
const COLS_TAG = "grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_52px_60px_48px_56px_48px_68px_48px_148px] xl:grid-cols-[minmax(0,1fr)_128px_52px_60px_48px_56px_48px_68px_48px_148px]";
const PAGE = 30;

/** "https://grok.com/marketplace/plugins/cursor/eight-sleep" -> "grok.com/marketplace/plugins/cu…" */
export const shortLinks = (t: string) =>
  t.replace(/https?:\/\/(www\.)?(\S+)/g, (_m, _w, rest: string) => (rest.length > 28 ? `${rest.slice(0, 28)}…` : rest.replace(/\/$/, "")));

function Thumb({ p }: { p: TablePost }) {
  const first = p.media[0];
  return (
    <div className="relative size-10 shrink-0 overflow-hidden rounded-md bg-muted">
      {first ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={first.url} alt="" loading="lazy" className="size-full object-cover" />
          {first.type !== "photo" && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/25">
              <Play className="size-3.5 fill-white text-white" />
            </span>
          )}
          {p.media.length > 1 && <span className="absolute right-0.5 bottom-0.5 rounded bg-black/60 px-1 text-[9px] leading-3.5 font-medium text-white">+{p.media.length - 1}</span>}
        </>
      ) : (
        <Avatar src={p.author.avatarUrl} name={p.author.username} size={40} />
      )}
    </div>
  );
}

function Lead({ n, scanned, dot }: { n: number; scanned: boolean; dot: string }) {
  if (!scanned) return <span className="hidden text-right text-[13px] text-muted-foreground/60 md:block">–</span>;
  if (!n) return <span className="hidden text-right text-[13px] text-muted-foreground tabular-nums md:block">0</span>;
  return (
    <span className="hidden items-center justify-end gap-1.5 text-[13px] font-medium tabular-nums md:flex">
      <span className={`size-1.5 rounded-full ${dot}`} />
      {n}
    </span>
  );
}

function Row({ p, remaining, tag, showAuthor }: { p: TablePost; remaining: number; tag: boolean; showAuthor: boolean }) {
  const href = `/posts/${encodeURIComponent(p.id)}`;
  const text = tweetText(p.text);
  const num = "hidden text-right text-[13px] text-muted-foreground tabular-nums md:block";
  return (
    <div className={`group relative grid ${tag ? COLS_TAG : COLS} items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0 hover:bg-muted/40`}>
      <Link href={href} className="absolute inset-0" aria-label="Open post" />
      <div className="pointer-events-none relative flex min-w-0 items-start gap-3 [&_a]:pointer-events-auto">
        <span className="relative shrink-0">
          <Thumb p={p} />
          {p.fresh && (
            <span
              role="img"
              aria-label="New"
              data-tip="New: found by the latest refresh"
              className="pointer-events-auto absolute -top-1 -left-1 size-3 rounded-full bg-sky-600 ring-2 ring-white"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] text-muted-foreground">
            {showAuthor && <span className="font-medium text-foreground/80">@{p.author.username} · </span>}
            {p.url ? (
              <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-foreground hover:underline" data-tip={`${new Date(p.createdAt).toLocaleString()} · open on X`}>
                {tweetDate(p.createdAt)}
              </a>
            ) : (
              <span>{tweetDate(p.createdAt)}</span>
            )}
            {p.monitor && (
              <span data-tip="Auto-refresh is on: new likes and replies are checked for you">
                {" · "}
                <RefreshCw className="mb-px inline size-3" /> Auto
              </span>
            )}
            {p.highSignal && !p.scanned && (
              <span className="font-medium text-emerald-700" data-tip="Plenty of readable replies and quotes: a good post to scan">
                {" · "}
                <span className="mb-px inline-block size-1.5 rounded-full bg-emerald-500 align-middle" /> High signal
              </span>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug [overflow-wrap:anywhere] text-foreground" title={text}>
            {shortLinks(text) || <span className="text-muted-foreground">(no text)</span>}
          </p>
        </div>
      </div>
      {tag && (
        <div className="relative z-10 hidden min-w-0 xl:block">
          <CategorySelect postId={p.id} value={p.category} />
        </div>
      )}
      <span className={num}>{compact(p.replies)}</span>
      <span className={num}>{compact(p.reposts)}</span>
      <span className={num}>{compact(p.likes)}</span>
      <span className={num}>{compact(p.views)}</span>
      <span className={num}>{p.scanned ? p.people : <span className="text-muted-foreground/60">–</span>}</span>
      <Lead n={p.qualified} scanned={p.scanned} dot="bg-emerald-500" />
      <Lead n={p.maybe} scanned={p.scanned} dot="bg-amber-400" />
      <div className="relative z-10 flex justify-end">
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

/**
 * The posts table shared by Your posts and Competitors: one row per post with a fixed thumbnail
 * (media, else the author's avatar), two lines of text, X numbers, lead numbers and the scan action.
 * Rows load in pages as you scroll.
 */
export function PostTable({
  posts,
  remaining,
  tag = false,
  showAuthor = false,
  empty,
  footer,
}: {
  posts: TablePost[];
  remaining: number;
  /** Show the experiment tag column (your own posts). */
  tag?: boolean;
  /** Show @author in each row (competitors, several accounts at once). */
  showAuthor?: boolean;
  empty: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [count, setCount] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && setCount((c) => c + PAGE), { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [posts.length, count]);

  const router = useRouter();
  const params = useSearchParams();
  const cur = { key: params.get("sort") ?? "newest", dir: (params.get("dir") === "asc" ? "asc" : "desc") as SortDir };
  const sortBy = (key: string) => {
    const n = nextSort(cur, key);
    // Build from the live URL so the search box's ?q= (kept with replaceState) survives.
    const url = new URL(window.location.href);
    url.searchParams.set("sort", n.key);
    if (n.dir === "asc") url.searchParams.set("dir", "asc");
    else url.searchParams.delete("dir");
    router.replace(`${url.pathname}?${url.searchParams.toString()}`, { scroll: false });
  };
  const h = (k: string, label: string, tip?: string) => (
    <div key={k} className="hidden min-w-0 justify-end md:flex">
      <SortHead label={label} active={cur.key === k} dir={cur.dir} onSort={() => sortBy(k)} tip={tip} />
    </div>
  );
  return (
    <>
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {posts.length > 0 && (
          <div className={`hidden ${tag ? COLS_TAG : COLS} items-center gap-3 border-b border-border bg-muted/40 px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase md:grid`}>
            <SortHead label={cur.key === "oldest" ? "Post · oldest" : "Post · newest"} align="left" active={cur.key === "newest" || cur.key === "oldest"} dir={cur.key === "oldest" ? "asc" : "desc"} onSort={() => sortBy(cur.key === "newest" ? "oldest" : "newest")} tip="Sort by date" />
            {tag && <span className="hidden xl:block" data-tip="Tag posts by type to compare them on Usage & costs">Tag</span>}
            {h("replies", "Replies")}
            {h("reposts", "Reposts")}
            {h("likes", "Likes")}
            {h("views", "Views")}
            {h("leads", "Leads", "People found who engaged with the post. Click to sort")}
            {h("qualified", "Qualified")}
            {h("maybe", "Maybe")}
            <span />
          </div>
        )}
        {posts.slice(0, count).map((p) => (
          <Row key={p.id} p={p} remaining={remaining} tag={tag} showAuthor={showAuthor} />
        ))}
        {posts.length === 0 && <div className="px-4 py-14 text-center text-[13px] text-muted-foreground">{empty}</div>}
      </div>
      {count < posts.length ? (
        <div ref={sentinel} className="py-5 text-center">
          <button type="button" onClick={() => setCount((c) => c + PAGE)} className="text-[13px] text-muted-foreground hover:text-foreground hover:underline">
            Show more posts
          </button>
        </div>
      ) : (
        posts.length > 0 && footer && <div className="mt-4 flex justify-center">{footer}</div>
      )}
    </>
  );
}
