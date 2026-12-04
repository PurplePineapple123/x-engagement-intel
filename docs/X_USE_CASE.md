# Use-case description for the X developer portal

Paste the section between the rules into the use-case field in the X developer console. The description is binding, so it has to match what the app really does. Update it whenever a feature changes what is read, stored or sent elsewhere.

Last updated 2026-12-04: added competitor engagement analysis, and brought the text in line with the current app (sign-in for other founders, Claude scoring, website and email enrichment).

---

**What the app is.** Engagement Intel, operated by 188 Labs, is a lead-research tool for founders and small B2B teams. Each user signs in with X using OAuth 2.0 with read-only scopes (tweet.read, users.read, like.read, offline.access). The app never posts, likes, follows, sends DMs or takes any other action on X.

**Data we read.**
1. The signed-in user's own posts and their public metrics (GET /2/users/:id/tweets).
2. For a post the user picks, the public accounts that engaged with it: GET /2/tweets/:id/liking_users, /retweeted_by and /quote_tweets, plus replies from the last 7 days via recent search by conversation_id.
3. Competitor engagement analysis. A user can add public brand or founder accounts in their market (for example a competing company and its founders). We look the account up (GET /2/users/by/username/:username) and read its recent original posts (GET /2/users/:id/tweets). For a post the user picks, we read the public engagers with the same endpoints as in point 2. Every lookup is started by the user one post at a time, after the app shows the estimated cost. There is no bulk crawling and no background scanning unless the user turns on monitoring for one post, which re-checks that post on a schedule for up to 7 days. Protected accounts are never read.

**What users do with it.** The app shows each engaged account's public profile (name, handle, bio, website link, follower count) and any reply or quote text. It sorts the accounts by how well they fit the user's own written ideal-customer profile, and marks people found through a competitor's post as "via @competitor". The user reviews the list, corrects verdicts, and decides whether to open a profile on X and start a conversation themselves. Users also see which of their own posts bring in business-relevant engagement.

**Automated processing.** Public profile fields and reply or quote text are sent to Anthropic's Claude API to sort each account into qualified, maybe or not a fit, with a one-line reason. Anthropic does not train on API data. For leads the user picks, the app can read the website linked in the public profile (via Firecrawl) to check fit. Where the user has turned it on, it can also look up a business email for that website's domain (via Hunter) for leads that pass the user's rules. Each user's leads, verdicts and notes are private to their account. The app does not infer sensitive characteristics, build advertising audiences, or sell or share X data with anyone else.

**Limits we respect.** We follow X's rate limits and the 100-liker cap per post, and never work around either. Every call is metered against a per-user and an app-wide spend cap. Data is stored in a private database with encrypted tokens. We delete a post's data when it is deleted on X, and remove profiles that are deleted, protected or suspended, within 24 hours. All of a user's data is deleted when they disconnect or ask us to.

---

## Notes for Philip (not for the portal)

- **Likes on others' posts.** If liking_users comes back empty on competitor posts, the app already stops counting likes in its estimates. Nothing in the text above needs to change.
- **Email lookup is the riskiest line.** X's Developer Agreement restricts matching X users to off-X identities. Writing it down is honest, but it may draw a rejection or questions. To lower the risk, turn EMAIL_LOOKUP off and delete that sentence before you submit.
- **Questions you could send X support:**
  1. Is it permitted to read the public engagers (likers, reposters, quoters, repliers) of public posts by other accounts, such as competitors, for manual B2B outreach on X, one post at a time?
  2. Is sending public profile fields and reply text to a third-party LLM API that doesn't train on the data acceptable for ICP scoring?
