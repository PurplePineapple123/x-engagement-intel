export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  website TEXT,
  product_description TEXT,
  icp TEXT,
  industries TEXT NOT NULL DEFAULT '[]',
  buyer_roles TEXT NOT NULL DEFAULT '[]',
  secondary_relationships TEXT NOT NULL DEFAULT '[]',
  exclusions TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per connected platform account (single user, so normally one row).
CREATE TABLE IF NOT EXISTS connections (
  platform TEXT PRIMARY KEY,
  platform_user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  avatar_url TEXT,
  access_token_enc TEXT NOT NULL,
  refresh_token_enc TEXT,
  expires_at INTEGER,
  scopes TEXT,
  connected_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  code_verifier TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,                -- "<platform>:<platform id>"
  platform TEXT NOT NULL,
  platform_post_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  text TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  category TEXT,                      -- broad | industry | product (experiment arm)
  impressions INTEGER,
  likes INTEGER NOT NULL DEFAULT 0,
  replies INTEGER NOT NULL DEFAULT 0,
  reposts INTEGER NOT NULL DEFAULT 0,
  quotes INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,               -- synthetic | live
  fetched_at TEXT NOT NULL,
  engagement_fetched_at TEXT,
  coverage TEXT                       -- JSON: accessible counts per engagement type
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,                -- "<platform>:<platform user id>"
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
  fetched_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS engagements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  type TEXT NOT NULL,                 -- like | repost | reply | quote
  source TEXT NOT NULL,               -- historical_lookup | activity_event | synthetic
  occurred_at TEXT,
  UNIQUE (post_id, account_id, type)
);

CREATE TABLE IF NOT EXISTS reviews (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  classification TEXT,                -- potential_customer | potential_partner | relevant_relationship | not_relevant | insufficient_info
  status TEXT NOT NULL DEFAULT 'unreviewed', -- unreviewed | reviewed | follow_up
  notes TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (account_id, business_id)
);

CREATE TABLE IF NOT EXISTS outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,                 -- conversation | opportunity
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Every request we make (or simulate) against a platform API, with its estimated cost.
CREATE TABLE IF NOT EXISTS api_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  platform TEXT NOT NULL,
  mode TEXT NOT NULL,                 -- live | synthetic
  endpoint TEXT NOT NULL,
  status INTEGER,
  post_reads INTEGER NOT NULL DEFAULT 0,
  user_reads INTEGER NOT NULL DEFAULT 0,
  owned_reads INTEGER NOT NULL DEFAULT 0,
  events INTEGER NOT NULL DEFAULT 0,
  est_cost_usd REAL NOT NULL DEFAULT 0,
  post_id TEXT,
  note TEXT
);

-- Idempotency for webhook deliveries.
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (datetime('now')),
  outcome TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_eng_post ON engagements(post_id);
CREATE INDEX IF NOT EXISTS idx_eng_account ON engagements(account_id);
CREATE INDEX IF NOT EXISTS idx_calls_post ON api_calls(post_id);
`;
