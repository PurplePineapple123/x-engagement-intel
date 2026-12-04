import { redirect } from "next/navigation";
import { q } from "@/lib/db";
import { env } from "@/lib/config";
import { requireUser } from "@/lib/session";
import { UsersManager, type AdminUserRow } from "@/components/users-manager";
import { globalSpend } from "@/lib/costs";
import { reconciliation, snapshotBalance } from "@/lib/platforms/x/balance";
import Link from "next/link";

/** Admins only: everyone who has signed up, newest first, with what they've set up, done and spent. */
export default async function UsersPage() {
  const me = await requireUser();
  if (!me.is_admin) redirect("/");
  const users = await q<AdminUserRow>(
    `SELECT u.id, u.username, u.name, u.avatar_url, u.is_admin, u.blocked, u.budget_usd::float8 AS budget_usd, u.created_at, u.last_login_at,
       u.onboarded_at, u.x_website,
       (SELECT b.website FROM businesses b WHERE b.owner_id = u.id AND b.website IS NOT NULL AND b.website <> '' ORDER BY b.is_active DESC, b.id LIMIT 1) AS business_website,
       (SELECT b.name FROM businesses b WHERE b.owner_id = u.id ORDER BY b.is_active DESC, b.id LIMIT 1) AS business_name,
       (SELECT COUNT(*) FROM posts p WHERE p.owner_id = u.id AND p.competitor_id IS NULL)::int AS posts,
       (SELECT COUNT(*) FROM post_scans s WHERE s.owner_id = u.id AND s.finished_at IS NOT NULL)::int AS scans,
       (SELECT COUNT(DISTINCT e.account_id) FROM engagements e JOIN posts p ON p.id = e.post_id WHERE p.owner_id = u.id)::int AS leads,
       COALESCE((SELECT SUM(c.est_cost_usd) FROM api_calls c WHERE c.owner_id = u.id AND c.mode = 'live'), 0)::float8 AS spent
     FROM users u ORDER BY u.is_admin DESC, u.created_at DESC`,
  );
  const known = new Set(users.map((u) => u.username.toLowerCase()));
  const invites = (await q<{ username: string; invited_by: string | null; created_at: string }>("SELECT * FROM invites ORDER BY created_at DESC")).filter(
    (i) => !known.has(i.username),
  );
  const weekAgo = daysAgoIso(7);
  const newThisWeek = users.filter((u) => !u.is_admin && u.created_at >= weekAgo).length;
  const open = env.openSignup();
  // Real X balance: a fresh snapshot at most every 5 minutes, else the latest stored one.
  const fresh = await snapshotBalance("users page");
  const recon = await reconciliation(50);
  const balance = fresh?.total_balance ?? recon.latest?.total_usd ?? null;
  return (
    <div className="mx-auto max-w-4xl px-4 py-6 sm:px-8">
      <h1 className="text-xl font-semibold">Users</h1>
      <p className="mt-1 mb-5 text-sm text-muted-foreground">
        {open
          ? `Sign-up is open: anyone who signs in with X gets their own private workspace and a $${env.newUserBudgetUsd()} spend cap.`
          : "Sign-up is invite-only: people need an invite for their X handle."}{" "}
        Only admins see this page, and nobody sees anyone else&apos;s data.
      </p>
      <div className="mb-6 grid grid-cols-2 gap-px sm:grid-cols-4 overflow-hidden rounded-xl border border-border bg-border text-sm">
        <Stat label="People" value={String(users.length)} />
        <Stat label="New, last 7 days" value={String(newThisWeek)} />
        <Stat
          label="Spent, all users"
          value={`$${(await globalSpend()).toFixed(2)}`}
          sub={`of $${env.globalBudgetUsd().toFixed(0)} overall limit`}
          title="GLOBAL_BUDGET_USD. Past it, live work stops for everyone."
        />
        <Stat
          label="X balance (real)"
          value={balance === null ? "—" : `$${balance.toFixed(2)}`}
          sub={recon.estimated > 0.05 ? `X billed $${recon.charged.toFixed(2)} of $${recon.estimated.toFixed(2)} est.` : undefined}
          title="From X's credits API. Your X developer account also pays for your other X apps, so drops can include their spend. Click for the scan-by-scan check on Economics."
          href="/economics"
        />
      </div>
      <UsersManager users={users} invites={invites} meId={me.id} defaultBudget={env.newUserBudgetUsd()} adminBudget={env.budgetUsd()} showInvites={!open} newSince={weekAgo} />
    </div>
  );
}

/** Outside the component: rendering itself stays pure. */
function daysAgoIso(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function Stat({ label, value, sub, title, href }: { label: string; value: string; sub?: string; title?: string; href?: string }) {
  const body = (
    <>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums">
        {value}
        {sub && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{sub}</span>}
      </div>
    </>
  );
  return href ? (
    <Link href={href} className="bg-card px-4 py-3 hover:bg-muted/50" title={title}>
      {body}
    </Link>
  ) : (
    <div className="bg-card px-4 py-3" title={title}>
      {body}
    </div>
  );
}
