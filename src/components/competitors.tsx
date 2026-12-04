"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  History,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addCompetitorAction,
  removeCompetitorAction,
  renameCompetitorGroupAction,
  syncCompetitorPostsAction,
  type ActionResult,
} from "@/app/actions";
import { cn, compact } from "@/lib/utils";
import { Avatar } from "./avatar";
import { AccountSearch } from "./account-search";
import { CompetitorFollowersCell, type CompetitorFollowersProps } from "./competitor-followers";

/** Account search + Track, sized for the page's header row. The cost sits in the tooltip; a result line shows only after a Track. */
export function AddCompetitor({
  estimate,
  live,
}: {
  estimate: string;
  live: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [handle, setHandle] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const trackRef = useRef<HTMLButtonElement>(null);
  // Bumped after each Track so the search forgets cached results (their "Tracked" marks are stale).
  const [round, setRound] = useState(0);
  const tip = live ? estimate : "Synthetic mode: no X API calls are made.";
  return (
    <div className="relative">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await addCompetitorAction(handle, "");
            setMsg(r);
            if (r.ok) {
              setHandle("");
              setRound((n) => n + 1);
              router.push(r.id ? `/competitors?c=${r.id}` : "/competitors", {
                scroll: false,
              });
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
          placeholder="Add account or @handle"
          live={live}
          className="h-8 w-64 min-w-0 [&_input]:text-[13px]"
        />
        <Button
          ref={trackRef}
          size="sm"
          className="h-8 rounded-lg px-3 text-[13px]"
          disabled={pending || !handle.trim()}
          title={tip}
        >
          {pending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Plus className="size-3.5" />
          )}
          {pending ? "Adding…" : "Track"}
        </Button>
      </form>
      {msg && (
        <div
          className={cn(
            "absolute top-full right-0 mt-1 text-[12px] whitespace-nowrap",
            msg.ok ? "text-muted-foreground" : "text-rose-600",
          )}
        >
          {msg.ok ? msg.message : msg.error}
        </div>
      )}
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

const COLS =
  "grid-cols-[minmax(0,1fr)_64px_72px] md:grid-cols-[minmax(180px,1.5fr)_minmax(100px,0.7fr)_76px_72px_64px_76px_minmax(150px,0.9fr)_64px]";
const MD = "hidden md:block";

/** Tracked accounts as one table, grouped by company (founders sit under their brand). Clicking a row narrows the posts below to it. */
export function CompetitorTable({
  groups,
  selected,
  loadEstimate,
  followers,
}: {
  groups: { company: string; items: CompetitorCard[] }[];
  selected: number | null;
  loadEstimate: string;
  /** New-follower watching per account (see CompetitorFollowersCell). */
  followers?: Record<number, CompetitorFollowersProps>;
}) {
  const names = groups.map((g) => g.company);
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div>
        <div
          className={`grid ${COLS} items-center border-b border-border bg-muted/40 px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase`}
        >
          <span>Account</span>
          <span className={MD}>Company</span>
          <span className={`${MD} text-right`}>Followers</span>
          <span className={`${MD} text-right`}>Scanned</span>
          <span className={`${MD} text-right`}>People</span>
          <span className="text-right">Qualified</span>
          <span className={`${MD} pl-4`}>New followers</span>
          <span />
        </div>
        {groups.map((g) =>
          g.items.map((c, i) => (
            <CompetitorRow
              key={c.id}
              c={c}
              active={selected === c.id}
              loadEstimate={loadEstimate}
              followers={followers?.[c.id]}
              company={
                i === 0 ? (
                  <GroupName
                    name={g.company}
                    same={
                      g.company.toLowerCase() ===
                      (c.name ?? c.username).toLowerCase()
                    }
                    ids={g.items.map((x) => x.id)}
                    others={names.filter((n) => n !== g.company)}
                  />
                ) : null
              }
            />
          )),
        )}
      </div>
    </div>
  );
}

/**
 * The group's label, editable in place. Typing another group's name moves these accounts into it, which is how a
 * founder joins their company's group when the app couldn't tell from their bio.
 */
function GroupName({
  name,
  same,
  ids,
  others,
}: {
  name: string;
  same?: boolean;
  ids: number[];
  others: string[];
}) {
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
        title={
          others.length
            ? "Rename this company, or type another company's name to group these accounts with it"
            : "Rename this company"
        }
        className="group/name relative z-10 flex max-w-full items-center gap-1 truncate text-[13px] text-foreground/80 hover:text-foreground"
      >
        {same ? (
          <span className="text-muted-foreground">–</span>
        ) : (
          <span className="truncate">{name}</span>
        )}
        <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/name:opacity-100" />
      </button>
    );
  return (
    <form
      className="relative z-10 flex items-center gap-1"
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
        className="h-7 w-full px-1.5 text-[13px]"
        aria-label="Company"
      />
      <datalist id={listId}>
        {others.map((o) => (
          <option key={o} value={o} />
        ))}
      </datalist>
      {pending && (
        <Loader2 className="size-3 animate-spin text-muted-foreground" />
      )}
      {err && <span className="text-[11px] text-rose-600">{err}</span>}
    </form>
  );
}

function CompetitorRow({
  c,
  active,
  loadEstimate,
  company,
  followers,
}: {
  c: CompetitorCard;
  active: boolean;
  loadEstimate: string;
  company: ReactNode;
  followers?: CompetitorFollowersProps;
}) {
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
        `group relative grid ${COLS} items-center border-b border-border px-3 py-2 text-[13px] last:border-b-0`,
        active ? "bg-sky-50/70" : "hover:bg-muted/40",
      )}
    >
      <Link
        href={active ? "/competitors" : `/competitors?c=${c.id}`}
        scroll={false}
        className="absolute inset-0"
        aria-label={
          active
            ? "Show posts from every account"
            : `Show @${c.username}'s posts and new followers`
        }
      />
      <div className="pointer-events-none relative flex min-w-0 items-center gap-2.5">
        <Avatar src={c.avatar_url} name={c.username} size={28} />
        <div className="min-w-0 leading-tight">
          <div className="truncate font-medium">{c.name ?? c.username}</div>
          <div className="truncate">
            <a
              href={`https://x.com/${c.username}`}
              target="_blank"
              rel="noreferrer"
              className="pointer-events-auto relative z-10 text-[12px] text-muted-foreground hover:text-foreground hover:underline"
            >
              @{c.username}
            </a>
          </div>
        </div>
      </div>
      <div className={`${MD} min-w-0 pr-3`}>{company}</div>
      <span className={`${MD} text-right text-muted-foreground tabular-nums`}>
        {c.followers == null ? "–" : compact(c.followers)}
      </span>
      <span
        className={`${MD} text-right text-muted-foreground tabular-nums`}
        title={`${c.scanned} of ${c.posts} loaded posts scanned`}
      >
        {c.scanned}/{c.posts}
      </span>
      <span className={`${MD} text-right tabular-nums`}>{c.people}</span>
      <span className="text-right tabular-nums">
        {c.qualified > 0 ? (
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span className="size-1.5 rounded-full bg-emerald-500" />
            {c.qualified}
          </span>
        ) : (
          <span className="text-muted-foreground">0</span>
        )}
      </span>
      <div className={`${MD} min-w-0 pl-4`}>{followers ? <CompetitorFollowersCell {...followers} /> : null}</div>
      <div
        className="relative z-10 flex items-center justify-end gap-0.5"
        title={note ?? undefined}
      >
        {pending ? (
          <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
        ) : confirm ? (
          <>
            <button
              onClick={() => act(() => removeCompetitorAction(c.id))}
              className="rounded px-1.5 py-0.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
            >
              Remove
            </button>
            <button
              onClick={() => setConfirm(false)}
              className="rounded px-1 py-0.5 text-xs text-muted-foreground hover:text-foreground"
            >
              Keep
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => act(() => syncCompetitorPostsAction(c.id))}
              title={`Check for new posts. ${loadEstimate}`}
              aria-label="Check for new posts"
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
            </button>
            <button
              onClick={() => setConfirm(true)}
              title="Stop tracking"
              aria-label="Stop tracking"
              className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-rose-700"
            >
              <Trash2 className="size-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Bottom-of-list: pages further back through one competitor's timeline. */
export function LoadOlderCompetitorPosts({
  competitorId,
  label,
}: {
  competitorId: number;
  label: string;
}) {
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
        {pending ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <History className="size-3.5" />
        )}
        {pending ? "Loading older posts…" : label}
      </Button>
      {msg && (
        <span
          className={
            msg.ok ? "text-xs text-muted-foreground" : "text-xs text-rose-600"
          }
        >
          {msg.ok ? msg.message : msg.error}
        </span>
      )}
    </div>
  );
}
