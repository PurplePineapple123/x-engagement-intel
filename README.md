# X Engagement Intelligence

Internal prototype for 188 Labs: open one of your own X posts, see which accounts engaged with it through the official API, review them by hand against a business's ideal customer profile, and measure which content produces real business relationships and at what cost.

Runs locally on **synthetic data** until you add X credentials. Everything that touches other people's X data is **off by default** behind explicit gates. Read [`docs/FEASIBILITY.md`](docs/FEASIBILITY.md) before enabling anything live.

## 1. Run it (no credentials needed)

Requires Node.js 20.9 or newer. Locally the app uses an embedded Postgres (PGlite, stored in `./data/pglite`), so no database setup is needed. When `DATABASE_URL` is set it uses that Postgres instead (Supabase in production).

```bash
npm install
cp .env.example .env.local
npm run dev          # http://localhost:3000
npm test             # 11 tests: OAuth state/PKCE, CRC, signatures, idempotency, caps, budget, synthetic flow
```

The first page load seeds four synthetic posts (one per experiment arm plus one uncategorized). Every synthetic handle starts with `demo_` and every website uses a reserved `.example` domain, so nothing maps to a real person. Synthetic runs record **simulated** costs at real prices so you can rehearse the economics.

## 1b. Hosted on Vercel + Supabase

- **Database:** Supabase project `x-engagement-intel` (us-east-1). The app connects as a dedicated role `xei_app` that only owns the `xei` schema (its `search_path`), through the shared transaction pooler `aws-2-us-east-1.pooler.supabase.com:6543` (the aws-0 and aws-1 hosts answer "tenant not found" for this project). Tables are created automatically on first request.
- **Hosting:** Vercel project `x-engagement-intel`, deployed from `main`. The whole site sits behind Vercel Authentication, so only members of the Vercel team can open it.
- **Env vars on Vercel:** `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY`, `APP_BUDGET_USD`, and the three gates (all `off`). Add `X_CLIENT_ID`, `X_CLIENT_SECRET` and `X_REDIRECT_URI=https://<your-domain>/api/auth/x/callback` when you create the X app.
- **Webhooks later:** X can't pass Vercel Authentication, so before enabling the Activity API create a Protection Bypass for Automation secret and register the webhook URL with it.

## 2. What's in the app

| Page | What it does |
|---|---|
| **Posts** | Your recent posts with impressions, likes, replies, reposts, *accessible* engaged accounts vs. total engagement, manually identified relevant accounts, and cost. Assign each post to an experiment arm. "Analyze audience" shows a worst-case cost estimate before anything runs. |
| **Audience review** (per post, or all posts) | Avatar, name, handle, bio, website, followers, engagement type, source post, manual classification (customer / partner / relationship / not relevant / insufficient info), follow-up flag, conversations and opportunities, and "Open on X". Keyboard: `j`/`k` move, `1`–`5` classify, `f` follow-up, `o` open. |
| **Economics** | The first experiment's comparison by arm: reach, engagement, accessible, reviewed, relevant, relevant per 1k impressions, X cost, cost per relevant account, conversations, opportunities. Plus a request ledger and budget. |
| **Business & ICP** | Editable company, product, ICP, industries, buyer roles, secondary relationships, exclusions. Redux is the default; Foodfluence is a placeholder. Reviews are stored per business. |
| **Connection & compliance** | Connect/disconnect X, gate status, delete all live X data. |

## 3. Architecture

```
src/lib/platforms/types.ts      platform-neutral interfaces (EngagementSource, PlatformProfile, …)
src/lib/platforms/x/            X adapter: OAuth PKCE, metered client, live + synthetic sources, webhook
src/lib/data.ts                 app logic on Postgres: posts, engagement, reviews, outcomes, economics, purge
src/lib/db.ts                   Postgres driver: postgres.js when DATABASE_URL is set, PGlite otherwise
src/lib/schema.ts               schema, applied idempotently on first query
src/lib/costs.ts                cost ledger, $10 budget guard, pre-run estimates
src/lib/config.ts               gates and env
src/app/                        Next.js App Router pages, server actions, OAuth + webhook routes
scripts/activity.ts             Activity API webhook/subscription management (gated)
```

- Tokens are encrypted at rest with AES-256-GCM. OAuth `state` is single-use and expires after 10 minutes.
- Every live request goes through one metered client that checks the remaining budget against the request's worst case first, logs billable resources, and surfaces 429s without retrying around them.
- `liking_users` is called once with `max_results=100`; the app never pages past X's 100-liker cap.
- Only posts authored by the connected account can be analysed.
- Protected accounts are counted but their name, bio and website are never stored.
- UI components follow shadcn/ui conventions (`components.json` is present), but were written by hand because the shadcn registry was unreachable from the build environment. `npx shadcn add <component>` works normally on your machine.

## 4. Gates

Set in `.env.local`; restart after changes.

| Gate | Default | Turn on when |
|---|---|---|
| `X_LIVE_OWN_READS` | off | You have an X app and credits. Reads only your profile and posts. |
| `X_LIVE_ENGAGEMENT` | off | X has confirmed in writing that the use case in `docs/X_USE_CASE.md` is permitted. |
| `X_ACTIVITY_API` | off | Same confirmation, plus a public HTTPS webhook URL. |
| `AI_SCORING` | off | Scores each engaged account against the ICP with Claude (`src/lib/scoring.ts`). Needs `ANTHROPIC_API_KEY`. Unlocked by Philip on 2026-12-03 without X's written approval; see docs/FEASIBILITY.md for the policy risk. |

## 5. Connecting your account and the first live experiment

### Step 0: setup (you)
1. At developer.x.com create a Project and an App. In **User authentication settings** choose OAuth 2.0, type **Web App**, permissions **Read**, callback `http://localhost:3000/api/auth/x/callback`, website `https://reduxpayments.com`.
2. Copy the OAuth 2.0 **Client ID** and **Client Secret** into `.env.local`. Generate `TOKEN_ENCRYPTION_KEY` with `openssl rand -base64 32`.
3. In the developer console, buy the smallest credit pack you're comfortable with and **set the spending limit to $10**.
4. Submit `docs/X_USE_CASE.md` and send X its three questions.

### Step 1: your own data only (safe to do now)
1. Set `X_LIVE_OWN_READS=on`, restart, open **Connection & compliance**, click **Connect X account**, approve on X.
2. **Posts → Sync recent posts.** Up to 20 posts at the owned-read rate: at most $0.02.
3. Paste URLs for any older posts you want in the experiment (one post read, $0.005 each).
4. Assign each post to an arm: the Austin sunset post as *Broad*, one subscriptions/payments post as *Industry*, one Redux post as *Product*.
5. Compare the app's ledger with **Usage** in the developer console. Record the real response fields (is `impression_count` present?) and the real charges.

### Step 2: engaged accounts (only after X's written confirmation)
1. Set `X_LIVE_ENGAGEMENT=on`, restart.
2. Start with **one small post** (under 20 likes). Click **Analyze audience**, check the estimate, confirm. Then check the console: did `liking_users` bill $0.010 or $0.001 per user? Update `ENGAGER_USER_UNIT` in `src/lib/platforms/x/pricing.ts` to match.
3. Analyze one post per arm. Worst case for all three is roughly $3.
4. Review every accessible account by hand. Mark conversations and opportunities as they happen. Read the comparison on **Economics**.

### Step 3: forward capture with the Activity API (after confirmation)
1. Expose the app over HTTPS (for example `cloudflared tunnel --url http://localhost:3000`) and set `X_ACTIVITY_API=on` and `X_BEARER_TOKEN`.
2. `npm run activity -- register-webhook https://<your-tunnel>/api/webhooks/x` (X runs the CRC check).
3. `npm run activity -- subscribe <webhook_id> like.create`, then repeat for `post.reply.create`, `post.quote.create`, `post.repost.create` if wanted.
4. Publish a post. Inbound likes now arrive as events at $0.001 each, without the 100-liker cap.

## 6. Data handling

- **Delete everything live:** Connection & compliance → Delete all live X data. Disconnecting deletes tokens.
- `post.delete` and `oauth.revoke` events are always processed, even with collection off.
- Profiles older than `PROFILE_MAX_AGE_DAYS` (default 30) are flagged stale. Automatic re-checking for deleted, suspended or protected accounts is not built yet (see FEASIBILITY §6).
- The SQLite file lives in `./data/` and is git-ignored.

## Multi-user

- Sign-in is "Sign in with X" (the same OAuth app). The X user id is the app user id; tokens are stored per user, encrypted.
- Open sign-up (default): anyone who signs in with X gets an account right away, with a `NEW_USER_BUDGET_USD` cap (default $2). Admins can change caps or block people on the admin-only **Users** page (sign-up dates, website, setup status, usage). `OPEN_SIGNUP=off` switches back to invite-only, where an admin adds X handles on the Users page and anyone else is refused without anything stored.
- `GLOBAL_BUDGET_USD` (default $50) caps live spend across all users together, since everyone runs on the same X, Claude, Firecrawl and Hunter accounts. Past it, live work is refused for everyone with a clear message.
- The account that was connected before multi-user becomes the first admin and keeps all existing data. `ADMIN_X_USERNAMES` can name more admins.
- Posts, leads, AI scores, business/ICP and spend are per user. Each user has their own live spend cap (`APP_BUDGET_USD`, default $10, editable per user on the Users page).
- Engaged-account profiles (public data) are shared storage, but a user only ever sees accounts that engaged with their own posts.

## Enrichment waterfall

`src/lib/enrichment.ts`. The Enrich button on a lead (or "Enrich shown" for up to 25 at once) shows the worst-case cost first. Then, per lead:

1. Website from the X profile, or the first link in the bio.
2. Firecrawl crawls that one page.
3. Claude checks it against the business's rules (Business & ICP → Enrichment scoring). Each rule is `condition => points` or `condition => discard`. A discard stops the waterfall.
4. Recent posts (X API, 20 posts) are checked for keywords, which add bonus points. This only runs when it could change the outcome.

Email and LinkedIn are not part of Enrich. Each is its own click per lead (**Find email**, **Find LinkedIn**, priced on the button) or in bulk from the selection bar, so you only pay for the fields you want (`POST /api/enrich/run` with `fields`). A lead that isn't enriched yet gets the company check first, since the email needs their domain. Re-enriching keeps what was already found.
- **Email:** Hunter, from first name, last name and company domain, then its domain search (the person, else the company inbox). Needs `EMAIL_LOOKUP=on`.
- **LinkedIn:** free first (a single linkedin.com/in link in their bio or on their site, which Enrich also fills in, or the one Hunter returned with the email), then People Data Labs person match on their X profile, name and company domain. Needs `LINKEDIN_LOOKUP=on` and `PDL_API_KEY`. PDL bills a match only (`PDL_USD_PER_MATCH`, default $0.28).

Every paid call goes into the per-user cost ledger and counts against that user's spend cap. Turn it on with `ENRICHMENT=on`, `FIRECRAWL_API_KEY` and `ANTHROPIC_API_KEY`.
