"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { inviteAction, removeUserAction, setUserBudgetAction, unblockUserAction, uninviteAction, type ActionResult } from "@/app/actions";

interface TeamUser {
  id: string;
  username: string;
  name: string | null;
  is_admin: number;
  blocked: number;
  budget_usd: number | null;
  spent: number;
  last_login_at: string | null;
}

export function TeamManager(props: { users: TeamUser[]; invites: { username: string; invited_by: string | null }[]; meId: string; defaultBudget: number; showInvites: boolean }) {
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<ActionResult>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(r.ok ? (r.message ? { ok: true, text: r.message } : null) : { ok: false, text: r.error });
      if (r.ok) after?.();
    });

  return (
    <div className="flex flex-col gap-6">
      {props.showInvites && (
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => inviteAction(handle), () => setHandle(""));
        }}
      >
        <input
          value={handle}
          onChange={(e) => setHandle(e.target.value)}
          placeholder="@handle or x.com/handle"
          className="h-9 w-72 rounded-lg border border-border bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring/40"
        />
        <Button size="sm" disabled={pending || !handle.trim()}>
          Invite
        </Button>
      </form>
      )}
      {msg && <div className={msg.ok ? "text-sm text-emerald-700" : "text-sm text-rose-600"}>{msg.text}</div>}

      <section>
        <h2 className="mb-2 text-sm font-medium">People</h2>
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {props.users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-4 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1">
                <span className="font-medium">@{u.username}</span>
                {u.is_admin ? <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">admin</span> : null}
                {u.blocked ? <span className="ml-2 rounded bg-rose-500/10 px-1.5 py-0.5 text-xs text-rose-700">blocked</span> : null}
                <div className="text-xs text-muted-foreground">{u.last_login_at ? `Last sign-in ${u.last_login_at.slice(0, 10)}` : "Never signed in"}</div>
              </div>
              <div className="text-right text-xs text-muted-foreground tabular-nums">
                ${u.spent.toFixed(2)} of
                <input
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={u.budget_usd ?? props.defaultBudget}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v !== (u.budget_usd ?? props.defaultBudget)) act(() => setUserBudgetAction(u.id, v));
                  }}
                  className="ml-1 h-7 w-16 rounded-md border border-border bg-background px-2 text-right text-xs"
                  title="Live spend cap (X + AI), USD"
                />
              </div>
              {u.id !== props.meId && !u.is_admin && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => act(() => (u.blocked ? unblockUserAction(u.id) : removeUserAction(u.id)))}
                >
                  {u.blocked ? "Unblock" : "Block"}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {props.invites.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-medium">Invited, not signed in yet</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
            {props.invites.map((i) => (
              <li key={i.username} className="flex items-center gap-4 px-4 py-3 text-sm">
                <span className="flex-1">@{i.username}</span>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => uninviteAction(i.username))}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
