import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Heart, MessageCircle, Quote, Repeat2, UserPlus } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { activeBusiness, getPerson, type TrailEvent } from "@/lib/data";
import { cn, compact, fmtDate } from "@/lib/utils";
import { currentUser } from "@/lib/session";
import { parseMedia } from "@/components/post-media";
import { EmbeddedTweet, Tweet } from "@/components/tweet";

const TYPE = {
  reply: { icon: MessageCircle, label: "Replied", verb: "replied to" },
  quote: { icon: Quote, label: "Quoted", verb: "quoted" },
  repost: { icon: Repeat2, label: "Reposted", verb: "reposted" },
  like: { icon: Heart, label: "Liked", verb: "liked" },
} as const;

const joinWords = (w: (string | undefined)[]) => {
  const xs = w.filter((x): x is string => Boolean(x));
  return xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
};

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
  const byPost = new Map<string, TrailEvent[]>();
  for (const e of p.events) byPost.set(e.post_id, [...(byPost.get(e.post_id) ?? []), e]);
  const posts = [...byPost.values()];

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
      <Link href="/audience" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All leads
      </Link>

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
                title={p.follow_baseline ? "Already followed you when follower tracking started" : "First seen following you by a follower check"}
              >
                <UserPlus className="size-3.5" />
                {p.follow_baseline ? "Follows you" : `Followed you · ${fmtDate(p.followed_at)}`}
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
          </div>
        </div>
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
        <Tile label="Posts engaged" value={String(p.trail_posts)} sub={byPost.size > 1 ? "Repeat engager" : "First time"} />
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
      {posts.length === 0 && (
        <p className="rounded-xl border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          No engagement on the posts you’ve scanned yet. They show up here because they follow you.
        </p>
      )}
      <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        {posts.map((evs) => {
          const post = evs[0];
          const live = post.post_source === "live";
          const writes = evs.filter((e) => e.content && (e.type === "reply" || e.type === "quote"));
          const light = evs.filter((e) => !writes.includes(e));
          const yours = (
            <EmbeddedTweet
              author={owner}
              text={post.post_text}
              media={parseMedia(post.post_media)}
              createdAt={post.post_created_at}
              href={`/posts/${encodeURIComponent(post.post_id)}`}
            />
          );
          const social = light.length ? (
            <>
              {light.map((e) => {
                const T = TYPE[e.type as keyof typeof TYPE];
                return T ? <T.icon key={e.type} className="size-3.5" /> : null;
              })}
              <span>
                {person.name ?? person.username} {joinWords(light.map((e) => TYPE[e.type as keyof typeof TYPE]?.verb).filter(Boolean))} your post
              </span>
            </>
          ) : null;
          return (
            <li key={post.post_id} className="px-4 py-3">
              {writes.length === 0 ? (
                <>
                  <div className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">{social}</div>
                  {yours}
                </>
              ) : (
                <div className="space-y-4">
                  {writes.map((e, i) => (
                    <Tweet
                      key={e.type}
                      author={person}
                      text={e.content}
                      createdAt={e.occurred_at ?? post.post_created_at}
                      url={live && e.ref_post_id ? `https://x.com/${p.username}/status/${e.ref_post_id}` : null}
                      social={i === 0 ? social : null}
                      replyingTo={e.type === "reply" ? owner.username : null}
                      quoted={yours}
                    />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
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
