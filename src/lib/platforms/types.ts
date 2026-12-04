/**
 * Platform-neutral shapes. The app only depends on these; each platform adapter
 * (currently just X) maps its API responses into them.
 */
export type Platform = "x";
export type EngagementType = "like" | "repost" | "reply" | "quote";

export interface PlatformProfile {
  platformUserId: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  avatarUrl: string | null;
  followers: number | null;
  verified: boolean;
  protected: boolean;
}

export interface PlatformPost {
  platformPostId: string;
  authorId: string;
  text: string;
  url: string;
  createdAt: string;
  impressions: number | null;
  likes: number;
  replies: number;
  reposts: number;
  quotes: number;
  /** Photos / video thumbnails attached to the post. */
  media?: PostMedia[];
}

export interface PostMedia {
  type: string;
  url: string;
}

export interface EngagedProfile {
  type: EngagementType;
  profile: PlatformProfile;
  occurredAt: string | null;
  /** What they wrote, for replies and quotes. Used as scoring evidence. */
  text?: string | null;
  /** Id of the reply or quote post itself, for linking to it. */
  refPostId?: string | null;
}

/** Billable units consumed by a call, used for cost metering. */
export interface Usage {
  postReads: number;
  userReads: number;
  ownedReads: number;
  /** Photos / video objects returned through expansions (billed since 2026-11-22). */
  mediaReads: number;
  events: number;
}

export interface PostCounts {
  likes: number;
  reposts: number;
  quotes: number;
  replies: number;
}

export interface EngagementFetchResult {
  engaged: EngagedProfile[];
  /** Per engagement type: how many accounts the API made available vs. the public total. */
  coverage: Record<EngagementType, { accessible: number; note: string }>;
}

/**
 * Called as a scan moves through the signals: once with an empty batch when a signal starts, then with each
 * page of people it returns, so the app can store and show leads while the rest is still being read.
 */
export type EngagementProgress = (type: EngagementType, batch: EngagedProfile[]) => Promise<void>;

export interface EngagementSource {
  readonly platform: Platform;
  readonly mode: "live" | "synthetic";
  me(): Promise<PlatformProfile>;
  /** Your newest posts, up to `limit`; with `since`, only posts created after it. */
  recentPosts(limit: number, since?: Date, until?: Date): Promise<PlatformPost[]>;
  post(id: string): Promise<PlatformPost | null>;
  /**
   * Everyone who engaged with a post. `dbPostId` is the app's id for the post (used to attribute costs);
   * it defaults to "x:<id>" for the user's own posts.
   */
  engagement(post: PlatformPost, dbPostId?: string, onProgress?: EngagementProgress, skip?: ReadonlySet<EngagementType>): Promise<EngagementFetchResult>;
  /** A post's current public counts, for any author. Used to skip lists that haven't changed since the last scan. */
  metrics(id: string, dbPostId?: string): Promise<PostCounts | null>;
  /** A public account by handle (competitor tracking). Null if it doesn't exist. */
  userByUsername(username: string): Promise<PlatformProfile | null>;
  /** Accounts whose name, handle or bio match `query` (X user search). Billed per account returned. */
  searchUsers(query: string, maxResults: number): Promise<PlatformProfile[]>;
  /** Another account's newest original posts (no reposts or replies), optionally older than `until`. */
  userPosts(user: { platformUserId: string; username: string }, limit: number, until?: Date): Promise<PlatformPost[]>;
  /** One page of the connected account's followers (X lists them newest first). */
  followers(maxResults: number, paginationToken?: string): Promise<FollowerPage>;
  /** One page of another account's followers (a tracked competitor), newest first. Billed per user returned. */
  followersOf(user: { platformUserId: string; username: string }, maxResults: number, paginationToken?: string): Promise<FollowerPage>;
}

export interface FollowerPage {
  profiles: PlatformProfile[];
  nextToken?: string;
}
