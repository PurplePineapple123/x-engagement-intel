import "server-only";

/**
 * Feature gates. Everything that touches individual-level X data defaults to OFF.
 * Turn a gate on only after the matching approval exists (see docs/FEASIBILITY.md §5).
 */
function flag(name: string): boolean {
  return (process.env[name] ?? "").toLowerCase() === "on";
}

export const gates = {
  /** OAuth connect + reading your own account and your own posts. Low risk, still costs money. */
  liveOwnReads: () => flag("X_LIVE_OWN_READS"),
  /** Fetching the individual accounts that engaged with a post (liking_users, retweeted_by, quotes, replies). */
  liveEngagement: () => flag("X_LIVE_ENGAGEMENT"),
  /** Processing X Activity API webhook events (inbound likes, replies, reposts, quotes). */
  activityApi: () => flag("X_ACTIVITY_API"),
  /**
   * Automated ICP qualification of individual accounts. Hard-disabled in code:
   * there is no implementation to switch on until X confirms the use case in writing.
   */
  autoQualification: () => false as const,
  /** Sending X user data to an external AI provider. Hard-disabled in code. */
  externalAi: () => false as const,
};

export const env = {
  clientId: () => process.env.X_CLIENT_ID ?? "",
  clientSecret: () => process.env.X_CLIENT_SECRET ?? "",
  redirectUri: () => process.env.X_REDIRECT_URI ?? "http://localhost:3000/api/auth/x/callback",
  appOwner: () => (process.env.X_AUTH_USER_IS_APP_OWNER ?? "true").toLowerCase() === "true",
  budgetUsd: () => Number(process.env.APP_BUDGET_USD ?? "10"),
  databasePath: () => process.env.DATABASE_PATH ?? "./data/app.db",
  encryptionKey: () => process.env.TOKEN_ENCRYPTION_KEY ?? "",
  /** Days after which a stored engaged-account profile is considered stale and hidden until refreshed. */
  profileMaxAgeDays: () => Number(process.env.PROFILE_MAX_AGE_DAYS ?? "30"),
};

export function hasXCredentials() {
  return Boolean(env.clientId() && env.clientSecret() && env.encryptionKey());
}
