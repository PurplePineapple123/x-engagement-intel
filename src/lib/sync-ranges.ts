/** Sync choices: the newest 20, or every post in a recent window (capped so the cost stays predictable). */
export const SYNC_RANGES = {
  latest: { label: "Latest 20 posts", days: null, limit: 20 },
  "7d": { label: "Last 7 days", days: 7, limit: 50 },
  "30d": { label: "Last 30 days", days: 30, limit: 100 },
  "90d": { label: "Last 90 days", days: 90, limit: 200 },
} as const;
export type SyncRange = keyof typeof SYNC_RANGES;

/** How many older posts "Sync older posts" pulls per click. */
export const OLDER_PAGE = 20;
