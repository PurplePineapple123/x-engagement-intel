/**
 * X API pay-per-use prices, verified against docs.x.com on 2026-12-03:
 *  - https://docs.x.com/x-api/getting-started/pricing   (reads)
 *  - https://docs.x.com/x-api/activity/event-pricing    (Activity API events)
 * Prices change; re-verify before each experiment and update here.
 */
export const X_PRICING = {
  verifiedOn: "2026-12-03",
  postRead: 0.005, // "Posts: Read" per resource returned
  userRead: 0.01, // "User: Read" per resource returned
  likeRead: 0.001, // "Like: Read" per resource returned (unclear whether liking_users bills this or userRead)
  ownedRead: 0.001, // GET /2/users/{id}/tweets etc. when id == authenticated user == app owner
  // Since 2026-11-22 objects returned through expansions (users, media, polls, places) bill at the
  // standard rate for that resource. Media has no row on the pricing page; X's forum gives $0.005.
  mediaRead: 0.005,
  expansionsBilledSince: "2026-11-22",
  events: {
    "like.create": 0.001,
    "post.reply.create": 0.005,
    "post.quote.create": 0.005,
    "post.repost.create": 0.005,
    "post.mention.create": 0.005,
    "follow.follow": 0.01,
    "follow.unfollow": 0.01,
    "oauth.revoke": 0,
    "post.delete": 0,
  } as Record<string, number>,
  /**
   * GET /2/users/{id}/followers bills "Following/Followers: Read" ($0.010 per user), or the owned-read
   * rate when {id} is the authenticated app owner. Checked on docs.x.com 2026-12-04.
   */
  followerRead: 0.01,
  /** Hard platform limit: liking_users returns at most 100 users per post, all time. */
  likingUsersCap: 100,
  /** Recent search only covers the last 7 days. */
  recentSearchDays: 7,
} as const;

/**
 * Conservative unit for user objects returned by liking_users / retweeted_by.
 * The pricing page does not say whether these bill as "User: Read" ($0.010) or
 * "Like: Read" ($0.001). We budget with the higher price until a live call proves otherwise.
 */
export const ENGAGER_USER_UNIT = X_PRICING.userRead;
