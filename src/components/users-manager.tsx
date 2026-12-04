"use client";

import { useState, useTransition } from "react";
import { Check, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/avatar";
import { inviteAction, removeUserAction, setUserBudgetAction, unblockUserAction, uninviteAction, type ActionResult } from "@/app/actions";

export interface AdminUserRow {
  id: string;
  username: string;
  name: string | null;
  avatar_url: string | null;
  is_admin: number;
  blocked: number;
  budget_usd: number | null;
  created_at: string;
  last_login_at: string | null;
  onboarded_at: string | null;
  x_website: string | null;
  business_website: string | null;
  business_name: string | null;
  posts: number;
  scans: number;
  leads: number;
  spent: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Dec 4, 2026" from an ISO timestamp, the same on server and client (UTC). */
const day = (iso: string | null) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}, ${iso.slice(0, 4)}` : null);

const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

export function UsersManager(props: {
  users: AdminUserRow[];
  invites: { username: string; invited_by: string | null }[];
  meId: string;
  defaultBudget: number;
  adminBudget: number;
  showInvites: boolean;
  /** Accounts created at or after this ISO time get a New badge. */
  newSince: string;
}) {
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

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {props.users.map((u) => {
          const site = u.business_website || u.x_website;
          const cap = u.budget_usd ?? (u.is_admin ? props.adminBudget : props.defaultBudget);
          const isNew = !u.is_admin && u.created_at >= props.newSince;
          return (
            <li key={u.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
              <Avatar src={u.avatar_url} name={u.username} size={36} />
              <div className="min-w-[220px] flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  {u.name && <span className="font-medium">{u.name}</span>}
                  <a href={`https://x.com/${u.username}`} target="_blank" rel="noreferrer" className="text-muted-foreground hover:text-foreground hover:underline">
                    @{u.username}
                  </a>
                  {u.is_admin ? <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">admin</span> : null}
                  {u.blocked ? <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-700">blocked</span> : null}
                  {isNew && !u.blocked ? <span className="rounded-full bg-sky-600 px-1.5 text-[11px] leading-[18px] font-medium text-white">New</span> : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  <span>Joined {day(u.created_at)}</span>
                  {u.last_login_at && u.last_login_at.slice(0, 10) !== u.created_at.slice(0, 10) && <span>· last sign-in {day(u.last_login_at)}</span>}
                  {site && (
                    <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-foreground hover:underline">
                      · <Globe className="size-3" />
                      {u.business_website && u.business_name && !host(site).toLowerCase().startsWith(u.business_name.toLowerCase()) ? `${u.business_name} (${host(site)})` : host(site)}
                    </a>
                  )}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                  {u.onboarded_at ? (
                    <span className="inline-flex items-center gap-0.5 text-emerald-700">
                      <Check className="size-3" />
                      Set up
                    </span>
                  ) : (
                    <span className="text-amber-700">Hasn&apos;t finished setup</span>
                  )}
                  <span>· {n(u.posts, "post")}</span>
                  <span>· {n(u.scans, "scan")}</span>
                  <span>· {n(u.leads, "person", "people")} found</span>
                </div>
              </div>
              <div className="text-right text-xs text-muted-foreground tabular-nums">
                ${u.spent.toFixed(2)} of $
                <input
                  type="number"
                  min={0}
                  step={1}
                  defaultValue={cap}
                  onBlur={(e) => {
                    const v = Number(e.target.value);
                    if (v !== cap) act(() => setUserBudgetAction(u.id, v));
                  }}
                  className="ml-0.5 h-7 w-16 rounded-md border border-border bg-background px-2 text-right text-xs"
                  title="Live spend cap (X + AI), USD"
                />
              </div>
              <div className="w-16 text-right">
                {u.id !== props.meId && !u.is_admin && (
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(() => (u.blocked ? unblockUserAction(u.id) : removeUserAction(u.id)))}>
                    {u.blocked ? "Unblock" : "Block"}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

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
