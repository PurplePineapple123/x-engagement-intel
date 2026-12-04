import { BackLink } from "@/components/back-link";
import { notFound } from "next/navigation";
import { ExternalLink, UserPlus } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { activeBusiness, getPerson, type TrailEvent } from "@/lib/data";
import { cn, compact, fmtDate } from "@/lib/utils";
import { currentUser } from "@/lib/session";
import { groupByPost, PersonTrail } from "@/components/person-trail";
import { RemoveLeadButton } from "@/components/remove-lead";

const VERDICT: Record<string, { label: string; cls: string }> = {
  qualified: { label: "Qualified", cls: "bg-emerald-600 text-white" },
  maybe: { label: "Maybe", cls: "bg-amber-500 text-white" },
  not: { label: "Not a fit", cls: "bg-zinc-700 text-white" },
};

const DAY = 86_400_000;

/** One person's engagement trail across all of your analysed posts. */
export default async function PersonPage(props: PageProps<"/people/[id]">) {
  const { id } = await props.params;
  const biz = await activeBusiness();
  const p = await getPerson(decodeURIComponent(id), biz.id);
  if (!p) notFound();

  // Group the events by the post they were on; events are already newest first.
  const posts = groupByPost(p.events);

  const first = p.first_seen ? new Date(p.first_seen).getTime() : null;
  const last = p.last_seen ? new Date(p.last_seen).getTime() : null;
  const spanDays = first && last ? Math.round((last - first) / DAY) : 0;
  const cadence = p.trail_posts > 1 && spanDays > 0 ? Math.max(1, Math.round(spanDays / (p.trail_posts - 1))) : null;
  const sinceLast = last ? daysSince(last) : null;
  const verdict = p.user_verdict ?? p.ai_verdict;
  const months = monthly(posts.map((evs) => evs[0]));
  const u = await currentUser();
  const owner = { name: u?.name ?? null, username: u?.username ?? "you", avatarUrl: u?.avatar_url ?? null };
  const person = { name: p.name, username: p.username, avatarUrl: p.avatar_url };

  return (
    <div className="mx-auto max-w-4xl px-8 py-6">
      <BackLink />

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar src={p.avatar_url} name={p.username} size={56} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h1 className="text-lg font-semibold">{p.name ?? `@${p.username}`}</h1>
              <span className="text-sm text-muted-foreground">@{p.username}</span>
              {p.followers != null && <span className="text-xs text-muted-foreground">· {compact(p.followers)} followers</span>}
            </div>
            {(p.ai_role || p.ai_company) && (
              <div className="mt-0.5 text-sm font-medium text-foreground/80">{[p.ai_role, p.ai_company].filter(Boolean).join(" at ")}</div>
            )}
            {p.followed_at && (
              <span
                className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200 ring-inset"
                title={
                  p.follow_baseline
                    ? "Already followed you when tracking started. X doesn’t say when they followed."
                    : "First seen following you by a follower check. X doesn’t give the exact follow date."
                }
              >
                <UserPlus className="size-3.5" />
                {p.follow_baseline ? `Follows you · since before ${fmtDate(p.followed_at)}` : `Followed you · ${fmtDate(p.followed_at)}`}
              </span>
            )}
            {p.bio && <p className="mt-2 text-sm text-muted-foreground">{p.bio}</p>}
            {p.website && (
              <a href={p.website} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-muted-foreground underline-offset-2 hover:underline">
                {p.website.replace(/^https?:\/\//, "")}
              </a>
            )}
          </div>
          <div className="flex flex-col items-end gap-2">
            {verdict && VERDICT[verdict] && (
              <span className={cn("rounded-md px-2 py-1 text-xs font-medium", VERDICT[verdict].cls)}>
                {VERDICT[verdict].label}
                {p.ai_score != null && ` · ${p.ai_score}`}
              </span>
            )}
            {p.source === "live" && (
              <a href={`https://x.com/${p.username}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                Open on X <ExternalLink className="size-3" />
              </a>
            )}
            <RemoveLeadButton id={p.account_id} removed={Boolean(p.removed_at)} />
          </div>
        </div>
        {p.removed_at && (
          <p className="mt-4 rounded-lg bg-muted px-4 py-2.5 text-sm text-muted-foreground">
            You removed this lead on {fmtDate(p.removed_at)}. They&apos;re hidden from your lists and skipped on rescans.
          </p>
        )}
        {p.ai_reason && (
          <p className="mt-4 rounded-lg bg-muted px-4 py-3 text-sm">
            <span className="font-medium">Why: </span>
            {p.ai_reason}
            {p.user_verdict && <span className="text-violet-600"> (you corrected this)</span>}
          </p>
        )}
      </section>

      {posts.length === 0 && <div className="h-6" />}
      <section className={cn("my-6 grid grid-cols-2 gap-3 md:grid-cols-4", posts.length === 0 && "hidden")}>
        <Tile label="Posts engaged" value={String(p.trail_posts)} sub={posts.length > 1 ? "Repeat engager" : "First time"} />
        <Tile
          label="Engagements"
          value={String(p.trail_likes + p.trail_replies + p.trail_reposts + p.trail_quotes)}
          sub={[
            p.trail_replies && `${p.trail_replies} repl${p.trail_replies === 1 ? "y" : "ies"}`,
            p.trail_quotes && `${p.trail_quotes} quote${p.trail_quotes === 1 ? "" : "s"}`,
            p.trail_reposts && `${p.trail_reposts} repost${p.trail_reposts === 1 ? "" : "s"}`,
            p.trail_likes && `${p.trail_likes} like${p.trail_likes === 1 ? "" : "s"}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
        <Tile label="First seen" value={p.first_seen ? fmtDate(p.first_seen) : "—"} sub={spanDays ? `${spanDays}-day span` : undefined} />
        <Tile
          label="Last seen"
          value={p.last_seen ? fmtDate(p.last_seen) : "—"}
          sub={[sinceLast != null && (sinceLast === 0 ? "today" : `${sinceLast}d ago`), cadence && `about every ${cadence}d`].filter(Boolean).join(" · ")}
        />
      </section>

      {months.length > 1 && (
        <section className="mb-6 rounded-xl border border-border bg-card p-5">
          <div className="mb-3 text-sm font-medium">Posts engaged per month</div>
          <div className="flex h-20 items-end gap-1.5">
            {months.map((m) => (
              <div key={m.key} className="flex flex-1 flex-col items-center gap-1" title={`${m.label}: ${m.n} post${m.n === 1 ? "" : "s"}`}>
                <div className="w-full rounded-sm bg-foreground/70" style={{ height: `${(m.n / Math.max(...months.map((x) => x.n))) * 56}px`, minHeight: m.n ? 3 : 0 }} />
                <span className="text-[10px] text-muted-foreground">{m.short}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <h2 className="mb-2 text-sm font-medium">Engagement trail</h2>
      {posts.length === 0 ? (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          No engagement on the posts you’ve scanned yet. They show up here because they follow you.
        </p>
      ) : (
        <PersonTrail person={person} owner={owner} events={p.events} />
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Covers the posts you’ve scanned. X doesn’t timestamp likes, so a like is dated by the post it was on.
      </p>
    </div>
  );
}

function daysSince(ts: number) {
  return Math.max(0, Math.round((Date.now() - ts) / DAY));
}

function monthly(events: TrailEvent[]) {
  const dates = events.map((e) => new Date(e.occurred_at ?? e.post_created_at));
  if (!dates.length) return [];
  const min = new Date(Math.min(...dates.map(Number)));
  const max = new Date(Math.max(...dates.map(Number)));
  const out: { key: string; label: string; short: string; n: number }[] = [];
  for (let d = new Date(Date.UTC(min.getUTCFullYear(), min.getUTCMonth(), 1)); d <= max; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
    out.push({
      key,
      label: d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
      short: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
      n: dates.filter((x) => `${x.getUTCFullYear()}-${x.getUTCMonth()}` === key).length,
    });
  }
  return out.slice(-12);
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border bg-card px-4 py-3">
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
