"use client";

import Link from "next/link";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { SortHead, nextSort, type SortDir } from "@/components/ui/sort-head";
import {
  History,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  addCompetitorAction,
  removeCompetitorAction,
  renameCompetitorGroupAction,
  syncCompetitorPostsAction,
  refreshCompetitorPostsAction,
  setCompetitorPostsDailyAction,
  type ActionResult,
} from "@/app/actions";
import { cn, compact } from "@/lib/utils";
import { control } from "@/components/ui/control";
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
              router.refresh();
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
/** Same, without Company: used while every account is its own company (the column would be all dashes). */
const COLS_SOLO =
  "grid-cols-[minmax(0,1fr)_64px_72px] md:grid-cols-[minmax(180px,1.6fr)_76px_72px_64px_76px_minmax(150px,1fr)_64px]";
const MD = "hidden md:block";

type CompSortKey = "name" | "company" | "followers" | "scanned" | "people" | "qualified" | "new_followers";
const COMP_SORT: Record<CompSortKey, (c: CompetitorCard, company: string) => number> = {
  name: () => 0,
  company: () => 0,
  followers: (c) => c.followers ?? -1,
  scanned: (c) => c.scanned,
  people: (c) => c.people,
  qualified: (c) => c.qualified,
  new_followers: (c) => (c.fw_started_at ? c.new_followers : -1),
};
/** A–Z by account name or company (the "desc" state, the first click, is A–Z). */
const textKey = (k: "name" | "company", a: { c: CompetitorCard; g: { company: string } }, b: { c: CompetitorCard; g: { company: string } }) =>
  k === "name" ? (a.c.name ?? a.c.username).localeCompare(b.c.name ?? b.c.username) : a.g.company.localeCompare(b.g.company);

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
  const showCompany = groups.some((g) => g.items.length > 1 || g.items.some((c) => g.company.toLowerCase() !== (c.name ?? c.username).toLowerCase()));
  const cols = showCompany ? COLS : COLS_SOLO;
  // Default: grouped by company. Clicking a header sorts every account as one flat list.
  const [sort, setSort] = useState<{ key: CompSortKey | "group"; dir: SortDir }>({ key: "group", dir: "desc" });
  const sortBy = (key: CompSortKey) => setSort((cur) => (cur.key === key && cur.dir === "asc" ? { key: "group", dir: "desc" } : nextSort(cur, key)));
  const flat = groups.flatMap((g) => g.items.map((c) => ({ c, g })));
  const rows =
    sort.key === "group"
      ? flat.map((x) => ({ ...x, first: x.g.items[0] === x.c }))
      : [...flat]
          .sort((a, b) => {
            const k = sort.key as CompSortKey;
            const d = COMP_SORT[k](a.c, a.g.company) - COMP_SORT[k](b.c, b.g.company) || 0;
            const t = k === "name" || k === "company" ? textKey(k, a, b) : 0;
            return sort.dir === "desc" ? (t ? t : -d) : t ? -t : d;
          })
          .map((x) => ({ ...x, first: true }));
  const head = (key: CompSortKey, label: string, cls: string, align: "left" | "right" = "right") => (
    <div className={cls}>
      <SortHead label={label} align={align} active={sort.key === key} dir={key === "name" || key === "company" ? (sort.dir === "desc" ? "asc" : "desc") : sort.dir} onSort={() => sortBy(key)} />
    </div>
  );
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      <div>
        <div
          className={`grid ${cols} items-center border-b border-border bg-muted/40 px-3 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase`}
        >
          {head("name", "Account", "flex min-w-0", "left")}
          {showCompany && head("company", "Company", "hidden min-w-0 md:flex", "left")}
          {head("followers", "Followers", "hidden min-w-0 justify-end md:flex")}
          {head("scanned", "Scanned", "hidden min-w-0 justify-end md:flex")}
          {head("people", "People", "hidden min-w-0 justify-end md:flex")}
          {head("qualified", "Qualified", "flex min-w-0 justify-end")}
          {head("new_followers", "New followers", "hidden min-w-0 pl-4 md:flex")}
          <span />
        </div>
        {rows.map(({ c, g, first }) => (
            <CompetitorRow
              key={c.id}
              c={c}
              active={selected === c.id}
              loadEstimate={loadEstimate}
              followers={followers?.[c.id]}
              cols={cols}
              company={
                !showCompany ? null :
                first ? (
                  <GroupName
                    name={g.company}
                    same={
                      g.company.toLowerCase() ===
                      (c.name ?? c.username).toLowerCase()
                    }
                    ids={g.items.map((x) => x.id)}
                    others={names.filter((n) => n !== g.company)}
                  />
                ) : (
                  ""
                )
              }
            />
          ))}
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
  cols,
}: {
  cols: string;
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
        `group relative grid ${cols} items-center border-b border-border px-3 py-2 text-[13px] last:border-b-0`,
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
      {company !== null && <div className={`${MD} min-w-0 pr-3`}>{company}</div>}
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

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};

/**
 * The posts feed's live controls: "Refresh posts" reads every tracked account's newest posts (cost in the tooltip),
 * Daily does it once a day on its own. Posts first found by the latest refresh get the blue New dot.
 */
export function CompetitorPostsBar({
  accounts,
  cost,
  daily,
  nextAt,
  lastAt,
}: {
  accounts: number;
  cost: number;
  daily: boolean;
  nextAt: string | null;
  lastAt: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [on, setOn] = useState(daily);
  const money = `$${cost.toFixed(2)}`;
  return (
    <div className="flex items-center gap-2.5">
      {msg ? (
        <span className={cn("max-w-64 truncate text-[12px]", msg.ok ? "text-muted-foreground" : "text-rose-600")}>{msg.ok ? msg.message : "Couldn't refresh. Try again."}</span>
      ) : (
        lastAt && (
          <span className="text-[12px] text-muted-foreground" suppressHydrationWarning>
            Refreshed {ago(lastAt)}
          </span>
        )
      )}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label="Refresh daily"
        disabled={pending}
        onClick={() => {
          const next = !on;
          setOn(next);
          start(async () => {
            const r = await setCompetitorPostsDailyAction(next);
            if (!r.ok) setOn(!next);
          });
        }}
        data-tip={
          on
            ? `Refreshes once a day${nextAt ? `, next ${new Date(nextAt).toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" })}` : ""}. Up to ${money} a day. Click to turn off.`
            : `Refresh every account's newest posts once a day: up to ${money} a day (≈ $${(cost * 30).toFixed(2)}/month).`
        }
        className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground disabled:opacity-50"
      >
        Daily
        <span className={cn("relative h-4 w-7 rounded-full transition-colors", on ? "bg-foreground" : "bg-zinc-300")}>
          <span className={cn("absolute top-0.5 size-3 rounded-full bg-white transition-all", on ? "left-3.5" : "left-0.5")} />
        </span>
      </button>
      <button
        type="button"
        className={control}
        disabled={pending || accounts === 0}
        data-tip={`Read the newest posts from all ${accounts} account${accounts === 1 ? "" : "s"}: up to ${money}. New ones get a blue dot.`}
        onClick={() =>
          start(async () => {
            setMsg(await refreshCompetitorPostsAction());
            router.refresh();
          })
        }
      >
        <RefreshCw className={pending ? "animate-spin" : ""} />
        {pending ? "Refreshing…" : "Refresh posts"}
      </button>
    </div>
  );
}

/** "All accounts" or one: the same filter as clicking a row in the accounts table. */
export function AccountFilter({ accounts, value }: { accounts: { id: number; username: string }[]; value: number | null }) {
  const router = useRouter();
  const go = (id: string) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("c", id);
    else url.searchParams.delete("c");
    router.replace(`${url.pathname}?${url.searchParams.toString()}`, { scroll: false });
  };
  return (
    <span className="inline-flex items-center gap-1">
      <select
        value={value ?? ""}
        onChange={(e) => go(e.target.value)}
        aria-label="Which account's posts"
        className={cn(
          "h-8 max-w-44 rounded-lg border bg-card px-2 text-[13px] outline-none focus:ring-2 focus:ring-ring/40",
          value ? "border-foreground/30 font-medium" : "border-border",
        )}
      >
        <option value="">All accounts</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            @{a.username}
          </option>
        ))}
      </select>
      {value != null && (
        <button
          type="button"
          onClick={() => go("")}
          data-tip="Show posts from all accounts"
          aria-label="Show posts from all accounts"
          className="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </span>
  );
}
