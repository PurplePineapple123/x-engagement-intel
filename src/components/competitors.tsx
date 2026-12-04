"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { History, Loader2, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addCompetitorAction, removeCompetitorAction, renameCompetitorGroupAction, syncCompetitorPostsAction, type ActionResult } from "@/app/actions";
import { cn, compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { AccountSearch } from "./account-search";

/** Account search + Track, with the cost of the lookup and first page of posts shown under it. Company is worked out on the server. */
export function AddCompetitor({ estimate, live }: { estimate: string; live: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const trackRef = useRef<HTMLButtonElement>(null);
  // Bumped after each Track so the search forgets cached results (their "Tracked" marks are stale).
  const [round, setRound] = useState(0);
  return (
    <div className="flex w-full flex-col gap-1 sm:w-[22rem]">
      <form
        className="flex w-full gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addCompetitorAction(handle, "");
            setMsg(r);
            if (r.ok) {
              setHandle("");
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
          onPick={() => trackRef.current?.focus()}
          placeholder="Search accounts or @handle"
          live={live}
          className="h-9 min-w-0 flex-1"
        />
        <Button ref={trackRef} size="sm" className="h-9" disabled={pending || !handle.trim()}>
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
          {pending ? "Adding…" : "Track"}
        </Button>
      </form>
      <div className="text-[11px] leading-snug text-muted-foreground">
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
  new_followers: number;
  fw_started_at: string | null;
}

/** Tracked accounts grouped by company. Clicking one filters the posts below to it. */
export function CompetitorGroups({ groups, selected, loadEstimate }: { groups: { company: string; items: CompetitorCard[] }[]; selected: number | null; loadEstimate: string }) {
  return (
    <div className="mb-4 flex flex-wrap gap-3">
      {groups.map((g) => (
        <section key={g.company} className="min-w-0 rounded-xl border border-border bg-card px-3 py-2.5">
          <GroupName name={g.company} ids={g.items.map((c) => c.id)} others={groups.filter((o) => o !== g).map((o) => o.company)} />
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

/**
 * The group's label, editable in place. Typing another group's name moves these accounts into it, which is how a
 * founder joins their company's group when the app couldn't tell from their bio.
 */
function GroupName({ name, ids, others }: { name: string; ids: number[]; others: string[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const listId = `groups-${ids[0]}`;
  const save = () => {
    const v = value.trim();
    if (!v || v === name) {
      setEditing(false);
      setValue(name);
      return;
    }
    start(async () => {
      const r = await renameCompetitorGroupAction(ids, v);
      if (!r.ok) return setErr(r.error);
      setErr(null);
      setEditing(false);
      router.refresh();
    });
  };
  if (!editing)
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        title={others.length ? "Rename this group, or type another group's name to merge into it" : "Rename this group"}
        className="group/name mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
      >
        {name}
        <Pencil className="size-3 opacity-0 transition-opacity group-hover/name:opacity-100" />
      </button>
    );
  return (
    <form
      className="mb-1.5 flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Input
        autoFocus
        value={value}
        list={listId}
        onChange={(e) => setValue(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setValue(name);
            setEditing(false);
          }
        }}
        className="h-6 w-44 px-1.5 text-xs"
        aria-label="Group name"
      />
      <datalist id={listId}>
        {others.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      {pending && <Loader2 className="size-3 animate-spin text-muted-foreground" />}
      {err && <span className="text-[11px] text-rose-600">{err}</span>}
    </form>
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
      <Link href={active ? "/competitors" : `/competitors?c=${c.id}`} scroll={false} className="flex min-w-0 items-center gap-2" title={active ? "Show all" : "Show this account's posts and track its new followers"}>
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
          {c.fw_started_at ? ` · +${c.new_followers} followers` : ""}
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
