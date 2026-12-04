import type { PostRow } from "@/lib/data";

/** Post list sorts, each "biggest / newest first". `dir=asc` in the URL flips any of them. */
export const POST_SORTERS: Record<string, (a: PostRow, b: PostRow) => number> = {
  newest: (a, b) => b.created_at.localeCompare(a.created_at),
  oldest: (a, b) => a.created_at.localeCompare(b.created_at),
  engagement: (a, b) => b.likes + b.replies + b.reposts + b.quotes - (a.likes + a.replies + a.reposts + a.quotes),
  replies: (a, b) => b.replies - a.replies,
  reposts: (a, b) => b.reposts + b.quotes - (a.reposts + a.quotes),
  likes: (a, b) => b.likes - a.likes,
  views: (a, b) => (b.impressions ?? -1) - (a.impressions ?? -1),
  leads: (a, b) => (b.engagement_fetched_at ? b.accessible : -1) - (a.engagement_fetched_at ? a.accessible : -1),
  qualified: (a, b) => (b.engagement_fetched_at ? b.qualified : -1) - (a.engagement_fetched_at ? a.qualified : -1),
  maybe: (a, b) => (b.engagement_fetched_at ? b.maybe : -1) - (a.engagement_fetched_at ? a.maybe : -1),
};

export function postSort(sp: Record<string, string | string[] | undefined>) {
  const sort = typeof sp.sort === "string" && sp.sort in POST_SORTERS ? sp.sort : "newest";
  const dir: "asc" | "desc" = sp.dir === "asc" ? "asc" : "desc";
  return { sort, dir };
}

/** Sorts in place by the chosen key; ties keep newest first. */
export function sortPosts(posts: PostRow[], sort: string, dir: "asc" | "desc") {
  const by = POST_SORTERS[sort] ?? POST_SORTERS.newest;
  return posts.sort((a, b) => (dir === "asc" ? -by(a, b) : by(a, b)) || POST_SORTERS.newest(a, b));
}
