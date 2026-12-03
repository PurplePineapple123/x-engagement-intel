import { PageHeader } from "@/components/page-header";
import { ConnectActions } from "@/components/connect-actions";
import { Avatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { env, gates, hasXCredentials } from "@/lib/config";
import { getConnection } from "@/lib/platforms/x/oauth";
import { X_SCOPES } from "@/lib/platforms/x/fields";

const ERRORS: Record<string, string> = {
  gate: "Live reads are off. Set X_LIVE_OWN_READS=on in the Vercel env vars (or .env.local) and redeploy.",
  credentials: "X_CLIENT_ID, X_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY must be set in the Vercel env vars (or .env.local).",
  invalid_state: "OAuth state check failed or expired. Try connecting again.",
  token_exchange_failed: "Token exchange failed. Check the client ID/secret and that the callback URL matches the X app settings exactly.",
  access_denied: "You cancelled the authorization on X.",
};

export default async function ConnectPage(props: PageProps<"/connect">) {
  const sp = await props.searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const conn = await getConnection();
  const creds = hasXCredentials();

  const gateRows = [
    { name: "X_LIVE_OWN_READS", on: gates.liveOwnReads(), what: "Connect your account; read your profile and your own posts.", needs: "X developer app + pay-per-use credits. Your own data only." },
    { name: "X_LIVE_ENGAGEMENT", on: gates.liveEngagement(), what: "Retrieve the individual accounts that liked, reposted, quoted or replied.", needs: "X's confirmation that the described use case is permitted." },
    { name: "X_ACTIVITY_API", on: gates.activityApi(), what: "Store inbound like/reply/repost/quote events from the webhook.", needs: "Same confirmation, plus a public HTTPS webhook URL." },
    { name: "Automated ICP qualification", on: gates.autoQualification(), what: "Scoring individual accounts against the ICP.", needs: "Explicit written approval from X. Not implemented in code.", locked: true },
    { name: "External AI processing", on: gates.externalAi(), what: "Sending X user data to an AI provider.", needs: "Confirmation this complies with X's redistribution terms. Not implemented.", locked: true },
  ];

  return (
    <div>
      <PageHeader title="Connection & compliance" description="Every capability that touches other people's X data is gated and off by default." />
      <div className="grid gap-4 px-6 py-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>X account</CardTitle>
            <CardDescription>OAuth 2.0 Authorization Code with PKCE. Scopes requested: {X_SCOPES.join(", ")} (read-only).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-sm">
            {error && <div className="rounded-md bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">{ERRORS[error] ?? error}</div>}
            {sp.connected && <div className="rounded-md bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-400">Connected.</div>}
            {conn ? (
              <div className="flex items-center gap-3">
                <Avatar src={conn.avatar_url} name={conn.username} size={36} />
                <div>
                  <div className="font-medium">{conn.name}</div>
                  <div className="text-xs text-muted-foreground">
                    @{conn.username} · 𝕏 · connected {conn.connected_at} UTC
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-muted-foreground">Not connected. The app is running on synthetic data.</div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <a
                href="/api/auth/x/login"
                className={buttonVariants({ size: "sm", variant: conn ? "outline" : "default" }) + (!gates.liveOwnReads() || !creds ? " pointer-events-none opacity-50" : "")}
              >
                {conn ? "Reconnect X" : "Connect X account"}
              </a>
              {!creds && <span className="text-xs text-muted-foreground">Add the X credentials first.</span>}
              {creds && !gates.liveOwnReads() && <span className="text-xs text-muted-foreground">Set X_LIVE_OWN_READS=on to enable.</span>}
            </div>
            <div className="text-xs text-muted-foreground">
              Callback URL to register in the X developer console: <code className="rounded bg-muted px-1">{env.redirectUri()}</code>
            </div>
            <ConnectActions connected={Boolean(conn)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Gates</CardTitle>
            <CardDescription>Set as env vars in Vercel (or .env.local locally); redeploy after changing.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3 text-xs">
              {gateRows.map((g) => (
                <li key={g.name} className="flex items-start gap-3">
                  <Badge variant={g.on ? "success" : g.locked ? "danger" : "outline"} className="mt-0.5 w-14 justify-center">
                    {g.on ? "on" : g.locked ? "locked" : "off"}
                  </Badge>
                  <div>
                    <div className="font-mono text-[11px] font-medium">{g.name}</div>
                    <div>{g.what}</div>
                    <div className="text-muted-foreground">Requires: {g.needs}</div>
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Data handling in this app</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              <li>Official X API v2 only. No scraping, browser automation, cookies or unofficial endpoints. Rate-limit responses are surfaced, never retried around.</li>
              <li>Read-only scopes. The app has no code path that posts, likes, follows or sends DMs.</li>
              <li>Liking users are capped by X at 100 per post. The app makes a single request and does not try to exceed it.</li>
              <li>Only posts authored by the connected account can be analysed.</li>
              <li>Protected accounts: only the ID is kept for counting; name, bio and website are never stored.</li>
              <li>Profile data older than {env.profileMaxAgeDays()} days is flagged stale. Deleted posts (post.delete events) and revocations (oauth.revoke) are processed even when collection is off.</li>
              <li>Tokens are encrypted at rest (AES-256-GCM). Disconnecting deletes them; “Delete all live X data” removes every stored post, profile, engagement and review.</li>
              <li>No off-platform identity matching or enrichment. Website links are shown exactly as the account publishes them.</li>
              <li>Classifications are manual. Nothing is inferred about sensitive characteristics.</li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
