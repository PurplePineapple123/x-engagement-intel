import { redirect } from "next/navigation";
import { q } from "@/lib/db";
import { env } from "@/lib/config";
import { requireUser } from "@/lib/session";
import { TeamManager } from "@/components/team-manager";
import { globalSpend } from "@/lib/costs";

export default async function TeamPage() {
  const me = await requireUser();
  if (!me.is_admin) redirect("/");
  const users = await q<{ id: string; username: string; name: string | null; is_admin: number; blocked: number; budget_usd: number | null; spent: number; last_login_at: string | null }>(
    `SELECT u.id, u.username, u.name, u.is_admin, u.blocked, u.budget_usd::float8 AS budget_usd, u.last_login_at,
       COALESCE((SELECT SUM(c.est_cost_usd) FROM api_calls c WHERE c.owner_id = u.id AND c.mode = 'live'), 0)::float8 AS spent
     FROM users u ORDER BY u.created_at`,
  );
  const known = new Set(users.map((u) => u.username.toLowerCase()));
  const invites = (await q<{ username: string; invited_by: string | null; created_at: string }>("SELECT * FROM invites ORDER BY created_at DESC")).filter(
    (i) => !known.has(i.username),
  );
  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <h1 className="text-xl font-semibold">Team</h1>
      <p className="mt-1 mb-6 text-sm text-muted-foreground">
        {env.openSignup()
          ? `Anyone can sign in with X and gets their own posts, ICP and a $${env.newUserBudgetUsd()} spend cap. Raise a cap here, or block someone.`
          : "Invite people by their X handle. Each person signs in with X and gets their own posts, ICP and spend cap."}{" "}
        Nobody sees anyone else&apos;s data.
      </p>
      <div className="mb-6 rounded-xl border border-border bg-card px-4 py-3 text-sm">
        All users together: <span className="font-medium tabular-nums">${(await globalSpend()).toFixed(2)}</span> of ${env.globalBudgetUsd().toFixed(2)}{" "}
        <span className="text-muted-foreground">(GLOBAL_BUDGET_USD). Past this, live work is refused for everyone.</span>
      </div>
      <TeamManager users={users} invites={invites} meId={me.id} defaultBudget={env.budgetUsd()} showInvites={!env.openSignup()} />
    </div>
  );
}
