"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, X } from "lucide-react";
import { tweetText } from "@/lib/web";
import { PostTable, type TablePost } from "./post-table";

export type FeedPost = TablePost;

/**
 * Your posts as a table, with one search box (filters as you type, kept in the URL)
 * beside the date range and sort controls passed in as `controls`.
 */
export function PostsFeed({
  posts,
  remaining,
  initialQuery,
  emptyText,
  controls,
  footer,
  placeholder = "Search your posts",
  competitors = false,
}: {
  placeholder?: string;
  /** Competitor posts: @author on each row, no Tag column. */
  competitors?: boolean;
  posts: FeedPost[];
  remaining: number;
  initialQuery: string;
  emptyText: string;
  controls?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const [query, setQuery] = useState(initialQuery);
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? posts.filter((p) => tweetText(p.text).toLowerCase().includes(q)) : posts), [posts, q]);

  // Keep the search in the URL (without a server round trip) so Back and reload keep it.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (q) url.searchParams.set("q", query.trim());
    else url.searchParams.delete("q");
    window.history.replaceState(window.history.state, "", url);
  }, [q, query]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative flex w-full items-center sm:w-72">
          <Search className="pointer-events-none absolute left-2.5 size-4 text-muted-foreground" />
          <input
            data-list-search
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-8 w-full rounded-lg border border-border bg-card pr-14 pl-8 text-[13px] outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring/40"
          />
          {query ? (
            <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2 rounded p-0.5 text-muted-foreground hover:text-foreground">
              <X className="size-3.5" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-2 rounded border border-border px-1 text-[10px] text-muted-foreground">⌘K</kbd>
          )}
        </label>
        {controls}
      </div>
      {q && (
        <div className="mb-2 text-xs text-muted-foreground">
          {shown.length} {shown.length === 1 ? "post matches" : "posts match"} &ldquo;{query.trim()}&rdquo;
        </div>
      )}
      <PostTable posts={shown} remaining={remaining} tag={!competitors} showAuthor={competitors} empty={q ? `No posts match "${query.trim()}".` : emptyText} footer={footer} />
    </div>
  );
}
