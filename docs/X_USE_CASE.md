# Draft use-case description for X developer review

Paste into the developer console's use-case field and send the three questions to X developer support. Edit freely; the description is binding, so it must stay accurate.

---

**Use case.** An internal, single-user analytics tool operated by 188 Labs for its founder's own X account (@PhilipPages). The founder authorizes the app with OAuth 2.0 (read-only scopes: tweet.read, users.read, like.read, offline.access). The tool reads the founder's own posts and public metrics, and for selected posts retrieves the public accounts that liked, reposted, quoted or replied, using GET /2/tweets/:id/liking_users, /retweeted_by, /quote_tweets and recent search by conversation_id.

**What the founder does with it.** He reviews the public profile information of those accounts (name, handle, bio, website link, follower count) in a private dashboard and manually notes whether an account appears to be a potential customer or partner for one of his companies, so he can decide whether to open the profile on X and start a conversation manually. He also measures which types of his own content produce more business-relevant engagement.

**What it does not do.** No posting, liking, following or DMs (no write scopes). No automated outreach. No off-X identity matching or contact enrichment. No sensitive-attribute inference. No advertising audiences. No sharing of X content with third parties, and no AI or machine-learning processing of X content. Only the connected account's own posts are analysed. No circumvention of rate limits or the 100-liker cap. Data is stored in a private, access-restricted database (Supabase) behind a login-protected site, with encrypted tokens, deleted on request, on content deletion/protection/suspension within 24 hours, and in full if access ends.

**Planned (not active, requesting confirmation before enabling).** X Activity API subscriptions for inbound like, reply, repost and quote events on the founder's own account, so future engagement is captured as it happens.

**Questions for X:**
1. Is storing the founder's manual, business-only classification of individual accounts that engaged with his posts (e.g. "potential customer", "not relevant") permitted under the Developer Agreement and Restricted Uses, given it is used only by him for manual outreach on X?
2. Is it permitted to automatically assess those accounts' public profile information (bio, website) against a written ideal-customer profile, run inside the app, without any third-party processing?
3. Is it permitted to send public profile fields (bio, website, display name) of those accounts to a third-party LLM API for that assessment, under a no-training, no-retention agreement with the provider? If not, under what tier or agreement would it be?
