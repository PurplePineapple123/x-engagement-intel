// Timestamps are stored as ISO-8601 text (UTC) so rows stay plain, serialisable values.
const NOW = `to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS businesses (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  website TEXT,
  product_description TEXT,
  icp TEXT,
  industries TEXT NOT NULL DEFAULT '[]',
  buyer_roles TEXT NOT NULL DEFAULT '[]',
  secondary_relationships TEXT NOT NULL DEFAULT '[]',
  exclusions TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS connections (
  platform TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  expires_at BIGINT,
  scopes TEXT,
  connected_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  platform_post_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  text TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  category TEXT,
  impressions INTEGER,
  likes INTEGER NOT NULL DEFAULT 0,
  replies INTEGER NOT NULL DEFAULT 0,
  reposts INTEGER NOT NULL DEFAULT 0,
  quotes INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT ${NOW},
  engagement_fetched_at TEXT,
  coverage TEXT
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  platform TEXT NOT NULL,
  platform_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  bio TEXT,
  website TEXT,
  avatar_url TEXT,
  followers INTEGER,
  verified INTEGER NOT NULL DEFAULT 0,
  protected INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  fetched_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS engagements (
  id SERIAL PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  source TEXT NOT NULL,
  occurred_at TEXT,
  UNIQUE (post_id, account_id, type)
);

CREATE TABLE IF NOT EXISTS reviews (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  classification TEXT,
  status TEXT NOT NULL DEFAULT 'unreviewed',
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY (account_id, business_id)
);

CREATE TABLE IF NOT EXISTS outcomes (
  id SERIAL PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

CREATE TABLE IF NOT EXISTS api_calls (
  id SERIAL PRIMARY KEY,
  at TEXT NOT NULL DEFAULT ${NOW},
  platform TEXT NOT NULL,
  mode TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  status INTEGER,
  post_reads INTEGER NOT NULL DEFAULT 0,
  user_reads INTEGER NOT NULL DEFAULT 0,
  owned_reads INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0,
  est_cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0,
  post_id TEXT,
  note TEXT
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT ${NOW},
  outcome TEXT NOT NULL
);

-- AI scoring: one verdict per account per business. user_verdict is the person's correction.
CREATE TABLE IF NOT EXISTS ai_scores (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  verdict TEXT NOT NULL,
  score INTEGER NOT NULL,
  role TEXT,
  company TEXT,
  reason TEXT,
  model TEXT NOT NULL,
  scored_at TEXT NOT NULL DEFAULT ${NOW},
  user_verdict TEXT,
  feedback_at TEXT,
  PRIMARY KEY (account_id, business_id)
);

ALTER TABLE engagements ADD COLUMN IF NOT EXISTS content TEXT;
-- The reply or quote post itself, so the UI can link straight to it.
ALTER TABLE engagements ADD COLUMN IF NOT EXISTS ref_post_id TEXT;

-- Multi-user: everyone signs in with X; the X user id is the app user id.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  access_token_enc TEXT,
  refresh_token_enc TEXT,
  expires_at BIGINT,
  scopes TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0,
  budget_usd DOUBLE PRECISION,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  last_login_at TEXT
);

-- Blocked users can't sign in or use the app (with open sign-up, removing someone would just let them sign up again).
ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked INTEGER NOT NULL DEFAULT 0;

-- Invite-only mode (OPEN_SIGNUP=off): an X handle must be listed here (or be an admin) to sign in for the first time.
CREATE TABLE IF NOT EXISTS invites (
  username TEXT PRIMARY KEY,
  invited_by TEXT,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);

-- One-time move of the single-user connection into users; that person becomes the admin.
INSERT INTO users (id, username, name, avatar_url, access_token_enc, refresh_token_enc, expires_at, scopes, is_admin)
  SELECT platform_user_id, username, name, avatar_url, access_token_enc, refresh_token_enc, expires_at, scopes, 1
  FROM connections WHERE platform = 'x'
  ON CONFLICT (id) DO NOTHING;
DELETE FROM connections;

ALTER TABLE businesses ADD COLUMN IF NOT EXISTS owner_id TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS owner_id TEXT;
-- Attached photos / video thumbnails as JSON [{type, url}].
ALTER TABLE posts ADD COLUMN IF NOT EXISTS media TEXT;
ALTER TABLE api_calls ADD COLUMN IF NOT EXISTS owner_id TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_owner ON posts(owner_id);
CREATE INDEX IF NOT EXISTS idx_biz_owner ON businesses(owner_id);
CREATE INDEX IF NOT EXISTS idx_calls_owner ON api_calls(owner_id);

-- Enrichment waterfall (src/lib/enrichment.ts): per-business scoring rules and one result per lead.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enrich_rules TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enrich_threshold DOUBLE PRECISION;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enrich_keywords TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS enrich_keyword_points DOUBLE PRECISION;
CREATE TABLE IF NOT EXISTS enrichments (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  status TEXT NOT NULL,
  total_score DOUBLE PRECISION,
  email TEXT,
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY (account_id, business_id)
);

-- Engagement trail: how many of the owner's posts the person had engaged with when last scored,
-- so a new engagement on another post triggers a re-score that weighs the repeat engagement.
ALTER TABLE ai_scores ADD COLUMN IF NOT EXISTS trail_posts INTEGER;

-- Cost accuracy. X bills media from expansions, and bills each resource once per UTC day.
ALTER TABLE api_calls ADD COLUMN IF NOT EXISTS media_reads INTEGER NOT NULL DEFAULT 0;
-- Resources in the response that X already billed earlier the same UTC day (not charged again).
ALTER TABLE api_calls ADD COLUMN IF NOT EXISTS dup_resources INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS x_seen (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  rid TEXT NOT NULL,
  PRIMARY KEY (day, kind, rid)
);
-- Snapshots of the real X credit balance (GET /2/usage/credits), with the app's own cumulative
-- X estimate at the same moment, so any two snapshots give "X charged" vs "app estimated".
CREATE TABLE IF NOT EXISTS x_balance (
  id SERIAL PRIMARY KEY,
  at TEXT NOT NULL DEFAULT ${NOW},
  total_usd DOUBLE PRECISION NOT NULL,
  prepaid_usd DOUBLE PRECISION,
  free_usd DOUBLE PRECISION,
  est_x_usd DOUBLE PRECISION NOT NULL,
  reason TEXT
);

-- Auto-monitor: re-scan a post on a schedule (hourly while it's under 48h old, then daily, until 7 days old).
ALTER TABLE posts ADD COLUMN IF NOT EXISTS monitor INTEGER NOT NULL DEFAULT 0;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS monitor_next_at TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS monitor_last_at TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS monitor_note TEXT;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS media_checked INTEGER NOT NULL DEFAULT 0;

-- Which step each lead's enrichment is on, polled by the lead card for live progress.
CREATE TABLE IF NOT EXISTS enrich_progress (
  account_id TEXT NOT NULL,
  business_id INTEGER NOT NULL,
  step TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY (account_id, business_id)
);

-- Followers: one row per person who follows the owner, first seen by a follower check.
-- baseline = 1 for people already following when tracking started (their follow date is unknown).
CREATE TABLE IF NOT EXISTS follows (
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  first_seen_at TEXT NOT NULL DEFAULT ${NOW},
  baseline INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (owner_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_account ON follows(account_id);
-- Per-user follower check: daily schedule plus the last run's result.
CREATE TABLE IF NOT EXISTS follower_sync (
  owner_id TEXT PRIMARY KEY,
  daily INTEGER NOT NULL DEFAULT 0,
  next_at TEXT,
  last_at TEXT,
  last_new INTEGER,
  last_note TEXT,
  started_at TEXT
);
-- A check running in the background: when it started, its phase, and how far it got. run_error keeps the last failure.
ALTER TABLE follower_sync ADD COLUMN IF NOT EXISTS running_at TEXT;
ALTER TABLE follower_sync ADD COLUMN IF NOT EXISTS run_phase TEXT;
ALTER TABLE follower_sync ADD COLUMN IF NOT EXISTS run_done INTEGER;
ALTER TABLE follower_sync ADD COLUMN IF NOT EXISTS run_target INTEGER;
ALTER TABLE follower_sync ADD COLUMN IF NOT EXISTS run_error TEXT;
-- 1 when the score already knew the person follows the owner; a new follow re-scores them.
ALTER TABLE ai_scores ADD COLUMN IF NOT EXISTS followed INTEGER;
-- Leads the person removed ("not a fit", or just not wanted). Per user, keyed on the X account, so rescans,
-- auto-monitor and All leads never bring them back, and they're skipped before AI scoring.
CREATE TABLE IF NOT EXISTS removed_leads (
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  removed_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY (owner_id, account_id)
);
-- When on, a removed person who later replies or quotes is flagged as "re-engaged" instead of staying silently hidden.
ALTER TABLE users ADD COLUMN IF NOT EXISTS resurface_removed INTEGER NOT NULL DEFAULT 1;
-- Competitor tracking: other brands' and founders' X accounts whose posts the user scans for leads.
-- Their posts live in posts with competitor_id set (id "cx:<owner>:<post id>", so two users can track the same account).
CREATE TABLE IF NOT EXISTS competitors (
  id SERIAL PRIMARY KEY,
  owner_id TEXT NOT NULL,
  platform_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  bio TEXT,
  avatar_url TEXT,
  followers INTEGER,
  company TEXT,
  source TEXT NOT NULL,
  added_at TEXT NOT NULL DEFAULT ${NOW},
  posts_synced_at TEXT,
  UNIQUE (owner_id, platform_user_id, source)
);
ALTER TABLE posts ADD COLUMN IF NOT EXISTS competitor_id INTEGER REFERENCES competitors(id) ON DELETE CASCADE;
-- When the app first saw a post (NULL for posts saved before this column). Competitor posts first seen
-- in the latest refresh are marked new: first_seen_at > competitors.posts_prev_synced_at.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS first_seen_at TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS posts_prev_synced_at TEXT;
-- Refresh every tracked competitor's newest posts once a day (per user).
ALTER TABLE users ADD COLUMN IF NOT EXISTS comp_posts_daily INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS comp_posts_next_at TEXT;
-- Auto-check new posts: hourly sync of your own posts; each new one is scanned and auto-monitored.
-- own_auto_since = when it was turned on (only posts from then on are picked up).
ALTER TABLE users ADD COLUMN IF NOT EXISTS own_auto INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS own_auto_since TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS own_auto_next_at TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS own_auto_last_at TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS own_auto_note TEXT;
-- Set once auto-check has handed a post to auto-monitor, so turning Auto off on that post sticks.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS auto_checked INTEGER NOT NULL DEFAULT 0;
-- Competitor followers: people seen following a tracked competitor. They become leads "via @handle".
-- baseline = 1 for the newest followers read when tracking started (their follow date is unknown).
CREATE TABLE IF NOT EXISTS competitor_follows (
  competitor_id INTEGER NOT NULL REFERENCES competitors(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  first_seen_at TEXT NOT NULL DEFAULT ${NOW},
  baseline INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (competitor_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_competitor_follows_account ON competitor_follows(account_id);
-- Per competitor follower tracking: started when, daily check, cap per check, the last result, and a background run.
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_started_at TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_daily INTEGER NOT NULL DEFAULT 0;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_cap INTEGER NOT NULL DEFAULT 100;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_next_at TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_last_at TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_last_note TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_running_at TEXT;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_run_done INTEGER;
ALTER TABLE competitors ADD COLUMN IF NOT EXISTS fw_run_error TEXT;
CREATE INDEX IF NOT EXISTS idx_posts_competitor ON posts(competitor_id);

-- MCP server (src/lib/mcp): OAuth 2.1 for AI clients (Claude, ChatGPT, Cursor...). Clients either register
-- (Dynamic Client Registration, kind 'dcr') or identify by a metadata URL (Client ID Metadata Document, kind 'cimd').
CREATE TABLE IF NOT EXISTS mcp_clients (
  client_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  client_name TEXT,
  client_uri TEXT,
  logo_uri TEXT,
  redirect_uris TEXT NOT NULL,
  fetched_at BIGINT,
  created_at TEXT NOT NULL DEFAULT ${NOW}
);
-- One per person per client they allowed; "Connected AI apps" lists these, and revoking one deletes its tokens.
CREATE TABLE IF NOT EXISTS mcp_grants (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  client_name TEXT,
  scope TEXT NOT NULL,
  resource TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mcp_grants_user ON mcp_grants(user_id);
-- Authorization codes, access tokens and refresh tokens. Only SHA-256 hashes are stored.
CREATE TABLE IF NOT EXISTS mcp_tokens (
  token_hash TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  grant_id TEXT REFERENCES mcp_grants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  scope TEXT NOT NULL,
  resource TEXT NOT NULL,
  redirect_uri TEXT,
  code_challenge TEXT,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mcp_tokens_grant ON mcp_tokens(grant_id);

-- New leads: when the app first found each engagement (not when it happened on X), so a rescan,
-- auto-monitor run or new scan can show "new since you last checked". Rows from before this column
-- existed take their post's scan time. users.leads_seen_at is the person's "Mark all seen" time.
ALTER TABLE engagements ADD COLUMN IF NOT EXISTS found_at TEXT;
ALTER TABLE engagements ALTER COLUMN found_at SET DEFAULT ${NOW};
UPDATE engagements e SET found_at = COALESCE(p.engagement_fetched_at, p.fetched_at)
  FROM posts p WHERE e.found_at IS NULL AND p.id = e.post_id;
ALTER TABLE users ADD COLUMN IF NOT EXISTS leads_seen_at TEXT;
-- Per-lead "seen": opening a lead (quick view or person page) clears its New badge without touching the rest.
CREATE TABLE IF NOT EXISTS lead_views (
  owner_id TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  seen_at TEXT NOT NULL DEFAULT ${NOW},
  PRIMARY KEY (owner_id, account_id)
);

-- A post's lead scan running in the background (POST /api/scan/run), polled by the post page for live progress.
-- step is like/repost/quote/reply/scoring; counts is JSON people found per signal; error keeps the last failure.
CREATE TABLE IF NOT EXISTS post_scans (
  post_id TEXT PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  running_at TEXT,
  step TEXT,
  counts TEXT,
  found INTEGER NOT NULL DEFAULT 0,
  scored INTEGER NOT NULL DEFAULT 0,
  to_score INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  finished_at TEXT
);
-- Guided first run (/welcome): onboarded_at is set when the person finishes or skips it.
-- x_website is the link on their X profile, used to prefill the company website.
-- People who already have posts or an ICP are past it, so they never see it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS onboarded_at TEXT;
-- Admin model comparisons (scoring with several Claude models on already-scored people, nothing saved).
-- A row with no started_at is queued; the hourly cron runs it and stores the JSON result.
CREATE TABLE IF NOT EXISTS model_compares (
  id SERIAL PRIMARY KEY,
  owner_id TEXT NOT NULL,
  models TEXT NOT NULL,
  requested_at TEXT NOT NULL DEFAULT ${NOW},
  started_at TEXT,
  finished_at TEXT,
  result TEXT,
  error TEXT
);
-- The post's public counts at its last live scan (JSON {likes,reposts,quotes,replies}). Rescans re-read a list
-- only when its count moved since then, so an unchanged post costs one cheap counts read instead of a full scan.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS scanned_counts TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS x_website TEXT;
-- x_bio is their X bio, a hint for who their competitors are.
ALTER TABLE users ADD COLUMN IF NOT EXISTS x_bio TEXT;
-- Competitors Claude found from the website and X profile (first run or "Suggest competitors"): offered on
-- /welcome and the Competitors page until tracked or dismissed. The X profile is looked up when suggested,
-- so tracking one later costs nothing.
CREATE TABLE IF NOT EXISTS competitor_suggestions (
  id SERIAL PRIMARY KEY,
  owner_id TEXT NOT NULL,
  business_id INTEGER NOT NULL,
  company TEXT NOT NULL,
  company_website TEXT,
  why TEXT,
  username TEXT NOT NULL,
  role TEXT,
  platform_user_id TEXT,
  name TEXT,
  bio TEXT,
  avatar_url TEXT,
  followers INTEGER,
  verified INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  dismissed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT ${NOW},
  UNIQUE (owner_id, business_id, username, source)
);
UPDATE users u SET onboarded_at = u.created_at WHERE u.onboarded_at IS NULL AND (
  EXISTS (SELECT 1 FROM posts p WHERE p.owner_id = u.id)
  OR EXISTS (SELECT 1 FROM businesses b WHERE b.owner_id = u.id AND b.icp IS NOT NULL AND b.icp <> ''));

-- Catching a business up on leads it has no verdict for yet (brand switcher banner): when the run started, and its error.
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS score_run_at TEXT;
ALTER TABLE businesses ADD COLUMN IF NOT EXISTS score_run_error TEXT;

CREATE INDEX IF NOT EXISTS idx_eng_post ON engagements(post_id);
CREATE INDEX IF NOT EXISTS idx_eng_account ON engagements(account_id);
CREATE INDEX IF NOT EXISTS idx_calls_post ON api_calls(post_id);
`;

export const SQL_NOW = NOW;
