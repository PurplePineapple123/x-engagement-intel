import { BackLink } from "@/components/back-link";
import { notFound } from "next/navigation";
import { ExternalLink, UserPlus } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { activeBusiness, dataMode, getPerson, markLeadViewed, type TrailEvent } from "@/lib/data";
import { cn, compact, fmtDate } from "@/lib/utils";
import { currentUser } from "@/lib/session";
import { groupByPost, PersonTrail } from "@/components/person-trail";
import { RemoveLeadButton } from "@/components/remove-lead";
import { PersonContact } from "@/components/person-contact";
import { budget } from "@/lib/costs";
import { emailLookupOn, enrichmentReady, estimateEnrichment, hunterUsd, linkedinLookupOn, pdlUsd } from "@/lib/enrichment";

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
  // Opening someone's page counts as seeing them: their New badge clears.
  await markLeadViewed(decodeURIComponent(id));

  // Group the events by the post they were on; events are already newest first.
  const posts = groupByPost(p.events);

  // Tiles cover everything they engaged with: your posts and the competitor posts you scanned.
  const when = p.events.map((e) => new Date(e.occurred_at ?? e.post_created_at).getTime());
  const first = when.length ? Math.min(...when) : null;
  const last = when.length ? Math.max(...when) : null;
  const count = (t: string) => p.events.filter((e) => e.type === t).length;
  const t = { likes: count("like"), replies: count("reply"), reposts: count("repost"), quotes: count("quote") };
  const compPosts = posts.filter((evs) => evs[0].comp_username).length;
  const spanDays = first && last ? Math.round((last - first) / DAY) : 0;
  const cadence = posts.length > 1 && spanDays > 0 ? Math.max(1, Math.round(spanDays / (posts.length - 1))) : null;
  const sinceLast = last ? daysSince(last) : null;
  const verdict = p.user_verdict ?? p.ai_verdict;
  const months = monthly(posts.map((evs) => evs[0]));
  const u = await currentUser();
  const owner = { name: u?.name ?? null, username: u?.username ?? "you", avatarUrl: u?.avatar_url ?? null };
  const person = { name: p.name, username: p.username, avatarUrl: p.avatar_url };
  const enrich =
    (await dataMode()) === "live"
      ? { blocked: enrichmentReady(), estimate: estimateEnrichment(), emailLookup: emailLookupOn(), emailCost: hunterUsd(), linkedinLookup: linkedinLookupOn(), linkedinCost: pdlUsd(), remaining: (await budget()).remaining }
      : undefined;
  const viaCompetitors = [...new Set(p.events.map((e) => e.comp_username).filter((x): x is string => Boolean(x)))];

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
            {p.competitorFollows.map((cf) => (
              <span
                key={cf.username}
                className="mt-1.5 mr-1.5 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800 ring-1 ring-violet-200 ring-inset"
                title={
                  cf.baseline
                    ? `Among @${cf.username}'s newest followers when you started tracking them. X doesn't say when they followed.`
                    : `First seen following @${cf.username} by a follower check. X doesn't give the exact follow date.`
                }
              >
                <UserPlus className="size-3.5" />
                {cf.baseline ? `Follows @${cf.username} · since before ${fmtDate(cf.first_seen_at)}` : `Followed @${cf.username} · ${fmtDate(cf.first_seen_at)}`}
              </span>
            ))}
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
        {viaCompetitors.length > 0 && (
          <p className="mt-3 text-xs text-muted-foreground">
            Engaged with competitor{viaCompetitors.length === 1 ? "" : "s"}{" "}
            {viaCompetitors.map((h, i) => (
              <span key={h}>
                {i > 0 && ", "}
                <span className="font-medium text-violet-700">@{h}</span>
              </span>
            ))}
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

      <PersonContact p={p} enrichment={p.enrichment} config={enrich} />

      {posts.length === 0 && <div className="h-6" />}
      <section className={cn("my-6 grid grid-cols-2 gap-3 md:grid-cols-4", posts.length === 0 && "hidden")}>
        <Tile
          label="Posts engaged"
          value={String(posts.length)}
          sub={compPosts ? `${posts.length - compPosts} yours · ${compPosts} competitor` : posts.length > 1 ? "Repeat engager" : "First time"}
        />
        <Tile
          label="Engagements"
          value={String(p.events.length)}
          sub={[
            t.replies && `${t.replies} repl${t.replies === 1 ? "y" : "ies"}`,
            t.quotes && `${t.quotes} quote${t.quotes === 1 ? "" : "s"}`,
            t.reposts && `${t.reposts} repost${t.reposts === 1 ? "" : "s"}`,
            t.likes && `${t.likes} like${t.likes === 1 ? "" : "s"}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        />
        <Tile label="First seen" value={first ? fmtDate(new Date(first).toISOString()) : "—"} sub={spanDays ? `${spanDays}-day span` : undefined} />
        <Tile
          label="Last seen"
          value={last ? fmtDate(new Date(last).toISOString()) : "—"}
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
