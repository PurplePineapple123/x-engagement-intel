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
   * Automated ICP scoring of engaged accounts with Claude (src/lib/scoring.ts).
   * Unlocked by Philip on 2026-12-03. Needs AI_SCORING=on and an Anthropic API key;
   * it sends public profile fields and reply/quote text to the Anthropic API.
   */
  autoQualification: () => flag("AI_SCORING") && Boolean(process.env.ANTHROPIC_API_KEY),
  /**
   * Enrichment waterfall (src/lib/enrichment.ts): crawls a lead's website with Firecrawl and checks it with Claude.
   * The email lookup step has its own switch, EMAIL_LOOKUP (+ HUNTER_API_KEY). Philip accepted the X-terms risk
   * of matching X users to emails on 2026-12-03.
   */
  enrichment: () => flag("ENRICHMENT") && Boolean(process.env.FIRECRAWL_API_KEY) && Boolean(process.env.ANTHROPIC_API_KEY),
};

export const env = {
  clientId: () => process.env.X_CLIENT_ID ?? "",
  clientSecret: () => process.env.X_CLIENT_SECRET ?? "",
  redirectUri: () => process.env.X_REDIRECT_URI ?? "http://localhost:3000/api/auth/x/callback",
  appOwner: () => (process.env.X_AUTH_USER_IS_APP_OWNER ?? "true").toLowerCase() === "true",
  /** Default live spend cap per user (X + Claude), in USD. Admins can override it per user. */
  budgetUsd: () => Number(process.env.APP_BUDGET_USD ?? "10"),
  encryptionKey: () => process.env.TOKEN_ENCRYPTION_KEY ?? "",
  /** Days after which a stored engaged-account profile is considered stale and hidden until refreshed. */
  /** Claude model used for scoring. */
  scoringModel: () => process.env.AI_SCORING_MODEL || "claude-sonnet-5-5",
  /** Anyone may sign in with X and use the app (default). OPEN_SIGNUP=off switches back to invite-only. */
  openSignup: () => (process.env.OPEN_SIGNUP ?? "on").toLowerCase() !== "off",
  /** Live spend cap given to each new non-admin account, in USD. Admins can change it per user on the Users page. */
  newUserBudgetUsd: () => Number(process.env.NEW_USER_BUDGET_USD ?? "2"),
  /** Cap on live spend across all users together, in USD. Work that would pass it is refused for everyone. */
  globalBudgetUsd: () => Number(process.env.GLOBAL_BUDGET_USD ?? "50"),
  /** Comma list of X handles that may always sign in and manage invites. */
  adminUsernames: () =>
    (process.env.ADMIN_X_USERNAMES ?? "")
      .split(",")
      .map((s) => s.trim().replace(/^@/, "").toLowerCase())
      .filter(Boolean),
  /** Local only: a "Continue as demo user" button on the sign-in page. Never on Vercel. */
  devLogin: () => flag("DEV_LOGIN") && !process.env.VERCEL,
  /** Public name of whoever runs the app, used on the Privacy and Terms pages. */
  operatorName: () => process.env.OPERATOR_NAME?.trim() || null,
  /**
   * How people reach the operator: SUPPORT_EMAIL if set, otherwise a DM to the first admin on X.
   * Shown on the Privacy and Terms pages and when someone runs out of credit.
   */
  support: (): { label: string; href: string | null } => {
    const email = process.env.SUPPORT_EMAIL?.trim();
    if (email) return { label: email, href: `mailto:${email}` };
    const admin = env.adminUsernames()[0];
    return admin ? { label: `@${admin} on X`, href: `https://x.com/${admin}` } : { label: "the person who shared this app", href: null };
  },
  profileMaxAgeDays: () => Number(process.env.PROFILE_MAX_AGE_DAYS ?? "30"),
};

export function hasXCredentials() {
  return Boolean(env.clientId() && env.clientSecret() && env.encryptionKey());
}
