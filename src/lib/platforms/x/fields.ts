/** Request profile fields inline so engaged accounts need no follow-up user lookups. */
export const USER_FIELDS = [
  "id",
  "name",
  "username",
  "description",
  "url",
  "entities",
  "profile_image_url",
  "public_metrics",
  "verified",
  "protected",
].join(",");

export const POST_FIELDS = ["id", "text", "author_id", "created_at", "public_metrics", "conversation_id", "attachments", "entities", "note_tweet"].join(",");

/** Photos and video thumbnails for your own posts, so the posts list can show them. */
export const MEDIA_PARAMS = { expansions: "attachments.media_keys", "media.fields": "media_key,type,url,preview_image_url" };

/** OAuth 2.0 scopes. Read-only. offline.access gives a refresh token (access tokens last 2h). follows.read lists your followers. */
export const X_SCOPES = ["tweet.read", "users.read", "like.read", "follows.read", "offline.access"];

export const X_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
export const X_TOKEN_URL = "https://api.x.com/2/oauth2/token";
/** Not documented on docs.x.com as of 2026-12-03; best-effort only. Users can always revoke in X settings. */
export const X_REVOKE_URL = "https://api.x.com/2/oauth2/revoke";
export const X_API = "https://api.x.com/2";
