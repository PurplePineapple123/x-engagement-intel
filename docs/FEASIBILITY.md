# Feasibility report: X engagement intelligence

Prepared 2026-12-03 from docs.x.com (API reference, pricing, Activity API, Developer Agreement dated April 27 2026, Developer Policy, Restricted uses). Not legal advice.

## 1. Bottom line

- **Technically feasible.** Every endpoint in the build directive exists on X API v2, works with OAuth 2.0 PKCE user tokens, and is available on pay-per-use. The X Activity API supports inbound `like.create` events for an authorized account at $0.001 each.
- **Not yet verified live.** There are no X credentials yet, so no real API response, bill or permission has been observed. "Verified" below means verified against current documentation. The first live experiment (README §5) is designed to produce the real responses and costs.
- **The binding constraint is policy, not code.** Reading your own account and posts is low risk. Retrieving, storing and commercially tagging the *individual accounts* that engaged with you is plausibly "individual profiling" under X's restricted uses, and analysis of X content is licensed only "as explicitly approved by X". That step stays gated until X confirms the use case in writing.
- **Automated qualification and third-party LLM processing are blocked** pending explicit written approval. The long-term product (automated social-intent prospecting for other companies) will very likely need an Enterprise agreement and may be refused.

## 2. Endpoints

| Function | Endpoint | Scopes (OAuth 2.0 user) | Limits | Billed as (pay-per-use) |
|---|---|---|---|---|
| Connected account | `GET /2/users/me` | `users.read tweet.read` | 75 / 15 min per user | User read, $0.010 |
| Recent posts | `GET /2/users/:id/tweets` | `tweet.read users.read` | 5–100 per page; 900 / 15 min per user | **Owned read $0.001/post** when the id is the authenticated user *and* that user owns the developer app; otherwise $0.005 |
| One post | `GET /2/tweets/:id` | `tweet.read users.read` | 900 / 15 min per user | Post read, $0.005 |
| Likers | `GET /2/tweets/:id/liking_users` | `tweet.read users.read like.read` | **Max 100 users per post, all time.** 75 / 15 min | Unclear: "User: Read" $0.010 or "Like: Read" $0.001. The app budgets at $0.010 until a live call settles it. |
| Reposters | `GET /2/tweets/:id/retweeted_by` | `tweet.read users.read` | 100 per page, no documented cap; 75 / 15 min | User read, $0.010 (assumed) |
| Quote posts | `GET /2/tweets/:id/quote_tweets` | `tweet.read users.read` | 10–100 per page; 75 / 15 min | Post read $0.005 + expanded author $0.010 |
| Replies | `GET /2/tweets/search/recent` with `conversation_id:<id> is:reply` | `tweet.read users.read` | **Last 7 days only**; 512-char query on self-serve; 300 / 15 min per user | Post read + expanded author |
| Users | `GET /2/users?ids=` | `tweet.read users.read` | Up to 100 ids; 900 / 15 min per user | User read, $0.010 |

Profile fields are requested inline (`user.fields=description,url,entities,profile_image_url,public_metrics,verified,protected`) and quote/reply authors via `expansions=author_id`, so no follow-up user lookups are needed. The current reference names the field parameter `post.fields`; older docs say `tweet.fields`. The client tries `post.fields` and falls back once on a 400.

**Coverage reality for your 635-like post:** at most 100 likers are retrievable, ever. Replies on any post older than 7 days are unreachable on pay-per-use. Reposters and quotes are fully retrievable. Protected accounts are omitted. So historical lookups can never answer "who are all 635 people"; only the Activity API (capturing likes as they happen) can, for future posts.

## 3. Authentication

- OAuth 2.0 Authorization Code with PKCE (S256). Authorize: `https://x.com/i/oauth2/authorize`. Token: `https://api.x.com/2/oauth2/token`.
- Scopes requested: `tweet.read users.read like.read offline.access`. All read-only. `like.read` is required by `liking_users` and by `like.create` Activity subscriptions.
- Access tokens last 2 hours; `offline.access` issues a refresh token. Auth codes expire after 30 seconds.
- Register the app as **Web App (confidential client)**; the token endpoint is called with HTTP Basic auth from the server.
- OAuth 1.0a is disabled for new apps and retires January 31, 2027. Not used.
- A user-token revoke endpoint is **not documented** on docs.x.com. The app attempts `POST /2/oauth2/revoke` best-effort, always deletes its stored tokens, and tells you to remove the app under X Settings → Security → Connected apps.

## 4. Pricing (verified 2026-12-03)

| Resource | Price |
|---|---|
| Post read | $0.005 per resource returned |
| User read | $0.010 per resource returned |
| Like read | $0.001 per resource returned |
| Owned read (own timeline, followers, liked posts, etc.) | $0.001 per resource |
| `like.create` event | $0.001 |
| `post.reply.create`, `post.quote.create`, `post.repost.create`, `post.mention.create` | $0.005 |
| `follow.follow` / `follow.unfollow` | $0.010 |
| `oauth.revoke`, `post.delete` | free |

- Resources are deduplicated within a 24-hour UTC day (soft guarantee), so re-reading the same account the same day should not bill twice.
- X's console has a **spending limit per billing cycle** that blocks requests when reached. Set it to $10 as a hard cap at X's side, in addition to this app's $10 cap.
- Free credits: $20 after the first credit purchase (adding a card alone no longer qualifies since October 13, 2026), plus a match of the first auto-recharge up to $50. Credits expire after 3 months. **Buying credits needs your approval and was not done.**
- Discrepancy: the general pricing page's webhook table omits `like.create` and the `post.*` events; the Activity API event-pricing page lists them. The event-pricing page is used here.

**Worst-case cost of one historical analysis** (likers at $0.010): 100 likers $1.00 + reposters $0.010 each + quotes $0.015 each + replies $0.015 each if under 7 days old. Your sunset post: about $1.19. If liking_users bills at the Like-read rate it drops to about $0.29.

**Forward capture:** 635 inbound like events cost $0.64. Event payloads include the liking user in `includes.users`; whether those included objects are billed separately is not documented and must be checked on the first live day.

## 5. Activity API (phase 2)

- Subscriptions: `POST /2/activity/subscriptions` with `{event_type, filter: {user_id, direction}, tag, webhook_id, expires_at?}`. Private events (inbound likes) require a user-context OAuth 2.0 token with `like.read`, and only for users who authorized the app. Self-serve limit: 1,500 subscriptions.
- Delivery: webhook or `GET /2/activity/stream` (2 connections). Webhook registered with `POST /2/webhooks` using the app-only bearer token; must be public HTTPS on the default port and answer within 10 seconds.
- CRC: `GET ?crc_token=` answered with `{"response_token": "sha256=" + base64(HMAC-SHA256(client_secret, crc_token))}`; tokens not matching `^[A-Za-z0-9_-]{48}$` get a 400. Re-validated roughly daily; invalid after 28 hours without validation.
- Signatures: `X-Twitter-Webhooks-Signature-OAuth2: sha256=<base64 HMAC of raw body>`, compared in constant time.
- Duplicates: deduplicate by `event_uuid`.
- Docs inconsistencies to check live: create-subscription response is nested `data.subscription` in the spec but flat in the quickstart.

Implemented in `src/lib/platforms/x/webhook.ts` and `scripts/activity.ts`: CRC, signature check, idempotency, `oauth.revoke` and `post.delete` handling (always on), inbound like/reply/quote/repost storage (gated by `X_ACTIVITY_API`). Locally you need a tunnel (for example Cloudflare Tunnel) to expose the webhook.

## 6. Policy assessment

| Activity | Assessment | Basis |
|---|---|---|
| Connect your own account; read your own posts and metrics | **OK** | Standard licensed use. Disclose it in the use case. |
| Show the public profiles of people who engaged, privately to you | **Probably OK if disclosed and approved.** | Display of X Content to users is licensed (Agreement II.A.2). Analysis is licensed only "as explicitly approved by X" (II.A.1). Use-case description is binding; deviations need prior approval (Policy). |
| Manually tagging individual accounts as potential customer / partner and tracking conversations | **Gray. Needs X's explicit confirmation.** | Restricted uses list "individual profiling or psychographic segmentation"; Agreement XIV.B bars analysis "inconsistent with X users' reasonable expectations of privacy" unless approved. A per-person commercial label stored over time is the closest thing in this tool to profiling. |
| Automated ICP qualification of individuals | **Unlocked 2026-12-03 by Philip (his decision), without written approval (accepted risk).** Behind `AI_SCORING`. | Same clauses, at scale and automated. |
| Sending profiles or posts to an external LLM | **Unlocked 2026-12-03 with AI scoring (accepted risk).** Public profile fields and reply/quote text go to the Anthropic API. | No transfer of Licensed Material to third parties except as permitted (III.A(d)); redistribution limited to IDs (Policy). The Grok exception is about model training, not inference. |
| Enriching accounts with off-X data (company databases, email finders, CRM matching) | **Do not do this.** | Off-X matching needs express opt-in consent from the person (Policy, Restricted uses). This includes tools like Apollo, Clay or ZoomInfo applied to X handles. |
| Opening a profile and reaching out manually | **OK if manual and respectful.** | Automation Rules cover automated DMs/follows; always honour opt-outs. The app has no write scopes. |
| Building ad audiences from engagers outside X | **Prohibited.** | Agreement III.A(l); Policy. |
| Inferring sensitive traits from bios | **Prohibited.** | Restricted uses, Sensitive information; Agreement XIV.B(d). Classifications are business-only. |
| Storing data | **OK with obligations.** | Keep stored content current; delete within 24 hours when content is deleted, protected or suspended, or on request; delete everything within 10 business days if access ends (Agreement IV.B, VII.I). |
| Pay-per-use for this tool | **OK for now.** | Pay-per-use covers "commercial prototyping" and apps with a limited number of end users (II.L). A multi-customer product needs Enterprise. |
| Display | **OK.** | Attribute X as the source, don't alter content, no iframes. |

### Gaps the app does not close yet

1. **Detecting deleted, suspended or newly protected engagers.** The app flags profiles older than 30 days as stale but does not yet re-check them. Before live use beyond a short experiment, add either a periodic `GET /2/users` refresh (costs $0.010 per account) or X's batch compliance jobs.
2. **The written approval itself.** Draft wording is in `docs/X_USE_CASE.md`.

## 7. What's needed from you

1. Create an X developer account, a Project, and an App (Web App, confidential client). Add callback `http://localhost:3000/api/auth/x/callback`. Copy the OAuth 2.0 Client ID and Secret into `.env.local`.
2. Submit the use case using `docs/X_USE_CASE.md`, and ask X developer support for written confirmation of the three specific questions in it.
3. Approve a credit purchase and set the console spending limit to $10.
4. For phase 2 only: a public HTTPS URL for the webhook, and the app-only bearer token.
