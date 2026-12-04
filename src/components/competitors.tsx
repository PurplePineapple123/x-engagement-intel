"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addCompetitorAction, removeCompetitorAction, syncCompetitorPostsAction, type ActionResult } from "@/app/actions";
import { cn, compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { AccountSearch } from "./account-search";

/** Handle + optional company, with the cost of the lookup and first page of posts shown up front. */
export function AddCompetitor({ estimate, live }: { estimate: string; live: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [handle, setHandle] = useState("");
  const [company, setCompany] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  // Bumped after each Track so the search forgets cached results (their "Tracked" marks are stale).
  const [round, setRound] = useState(0);
  return (
    <div className="flex w-full flex-col items-end gap-1 sm:w-auto">
      <form
        className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addCompetitorAction(handle, company);
            setMsg(r);
            if (r.ok) {
              setHandle("");
              setCompany("");
              setRound((n) => n + 1);
              router.push(r.id ? `/competitors?c=${r.id}` : "/competitors", { scroll: false });
            }
          });
        }}
      >
        <AccountSearch
          key={round}
          value={handle}
          onChange={(v) => {
            setHandle(v);
            setMsg(null);
          }}
          onPick={() => companyRef.current?.focus()}
          placeholder="Search accounts or @handle"
          live={live}
          className="h-9 w-full sm:w-60"
        />
        <Input
          ref={companyRef}
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder="Company (optional)"
          title="Groups a brand with its founders, e.g. Eight Sleep for @eightsleep and its founders"
          className="h-9 min-w-0 flex-1 bg-card text-sm sm:w-40 sm:flex-none"
        />
        <Button size="sm" disabled={pending || !handle.trim()}>
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {pending ? "Adding…" : "Track"}
        </Button>
      </form>
      <div className="text-[11px] text-muted-foreground">
        {msg ? (msg.ok ? msg.message : <span className="text-rose-600">{msg.error}</span>) : live ? estimate : "Synthetic mode: no X API calls are made."}
      </div>
    </div>
  );
}

export interface CompetitorCard {
  id: number;
  username: string;
  name: string | null;
  avatar_url: string | null;
  followers: number | null;
  company: string | null;
  posts: number;
  scanned: number;
  people: number;
  qualified: number;
}

/** Tracked accounts grouped by company. Clicking one filters the posts below to it. */
export function CompetitorGroups({ groups, selected, loadEstimate }: { groups: { company: string; items: CompetitorCard[] }[]; selected: number | null; loadEstimate: string }) {
  return (
    <div className="mb-4 flex flex-wrap gap-3">
      {groups.map((g) => (
        <section key={g.company} className="min-w-0 rounded-xl border border-border bg-card px-3 py-2.5">
          <div className="mb-1.5 text-xs font-medium text-muted-foreground">{g.company}</div>
          <div className="flex flex-wrap gap-1.5">
            {g.items.map((c) => (
              <CompetitorChip key={c.id} c={c} active={selected === c.id} loadEstimate={loadEstimate} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function CompetitorChip({ c, active, loadEstimate }: { c: CompetitorCard; active: boolean; loadEstimate: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const act = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      setNote(r.ok ? (r.message ?? null) : r.error);
      setConfirm(false);
      router.refresh();
    });
  return (
    <div
      className={cn(
        "group flex items-center gap-2 rounded-lg border px-2 py-1.5",
        active ? "border-foreground/40 bg-accent" : "border-border hover:bg-muted/40",
      )}
    >
      <Link href={active ? "/competitors" : `/competitors?c=${c.id}`} scroll={false} className="flex min-w-0 items-center gap-2" title={active ? "Show all" : "Show only this account's posts"}>
        <Avatar src={c.avatar_url} name={c.username} size={28} />
        <div className="min-w-0 leading-tight">
          <div className="truncate text-sm font-semibold">{c.name ?? c.username}</div>
          <div className="truncate text-xs text-muted-foreground">
            @{c.username} · {compact(c.followers)} followers
          </div>
        </div>
      </Link>
      <div className="ml-2 text-right text-xs leading-tight text-muted-foreground" title={note ?? undefined}>
        <div>
          <span className="font-semibold text-emerald-600 tabular-nums">{c.qualified}</span> qualified
        </div>
        <div className="tabular-nums">
          {c.scanned}/{c.posts} scanned
        </div>
      </div>
      <div className="ml-1 flex items-center">
        {pending ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : confirm ? (
          <>
            <button onClick={() => act(() => removeCompetitorAction(c.id))} className="rounded px-1.5 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-50">
              Remove
            </button>
            <button onClick={() => setConfirm(false)} className="rounded px-1.5 py-0.5 text-xs text-muted-foreground hover:text-foreground">
              Keep
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => act(() => syncCompetitorPostsAction(c.id))}
              title={`Check for new posts. ${loadEstimate}`}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
            </button>
            <button onClick={() => setConfirm(true)} title="Stop tracking" className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-rose-700">
              <Trash2 className="size-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Bottom-of-list: pages further back through one competitor's timeline. */
export function LoadOlderCompetitorPosts({ competitorId, label }: { competitorId: number; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-col items-center gap-1">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(await syncCompetitorPostsAction(competitorId, true));
            router.refresh();
          })
        }
      >
        {pending ? <Loader2 className="size-3.5 animate-spin" /> : <History className="size-3.5" />}
        {pending ? "Loading older posts…" : label}
      </Button>
      {msg && <span className={msg.ok ? "text-xs text-muted-foreground" : "text-xs text-rose-600"}>{msg.ok ? msg.message : msg.error}</span>}
    </div>
  );
}
