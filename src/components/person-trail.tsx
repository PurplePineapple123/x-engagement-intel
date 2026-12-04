import { Heart, MessageCircle, Quote, Repeat2 } from "lucide-react";
import type { TrailEvent } from "@/lib/data";
import { parseMedia } from "./post-media";
import { EmbeddedTweet, Tweet, type TweetAuthor } from "./tweet";

const TYPE = {
  reply: { icon: MessageCircle, verb: "replied to" },
  quote: { icon: Quote, verb: "quoted" },
  repost: { icon: Repeat2, verb: "reposted" },
  like: { icon: Heart, verb: "liked" },
} as const;

const joinWords = (w: (string | undefined)[]) => {
  const xs = w.filter((x): x is string => Boolean(x));
  return xs.length < 2 ? (xs[0] ?? "") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
};

/** Events grouped by the post they were on, newest post first (events arrive newest first). */
export function groupByPost(events: TrailEvent[]) {
  const byPost = new Map<string, TrailEvent[]>();
  for (const e of events) byPost.set(e.post_id, [...(byPost.get(e.post_id) ?? []), e]);
  return [...byPost.values()];
}

/**
 * One person's engagement trail, one row per post of yours, laid out like X: their reply or quote
 * as a tweet with your post embedded, or "Liked your post" above your post. Used by the person
 * page and the lead quick-view panel.
 */
export function PersonTrail({
  person,
  owner,
  events,
  dense,
}: {
  person: TweetAuthor;
  owner: TweetAuthor;
  events: TrailEvent[];
  /** Tighter rows for the side panel. */
  dense?: boolean;
}) {
  return (
    <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      {groupByPost(events).map((evs) => {
        const post = evs[0];
        const live = post.post_source === "live";
        const writes = evs.filter((e) => e.content && (e.type === "reply" || e.type === "quote"));
        const light = evs.filter((e) => !writes.includes(e));
        // A competitor's post shows its own author; yours shows you.
        const author: TweetAuthor = post.comp_username ? { name: post.comp_name, username: post.comp_username, avatarUrl: post.comp_avatar } : owner;
        const yours = (
          <EmbeddedTweet
            author={author}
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
              {person.name ?? person.username} {joinWords(light.map((e) => TYPE[e.type as keyof typeof TYPE]?.verb))}{" "}
              {post.comp_username ? `@${post.comp_username}'s post` : "your post"}
            </span>
          </>
        ) : null;
        return (
          <li key={post.post_id} className={dense ? "px-3 py-2.5" : "px-4 py-3"}>
            {writes.length === 0 ? (
              <>
                <div className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">{social}</div>
                {yours}
              </>
            ) : (
              <div className={dense ? "space-y-3" : "space-y-4"}>
                {writes.map((e, i) => (
                  <Tweet
                    key={e.type}
                    author={person}
                    text={e.content}
                    createdAt={e.occurred_at ?? post.post_created_at}
                    url={live && e.ref_post_id ? `https://x.com/${person.username}/status/${e.ref_post_id}` : null}
                    social={i === 0 ? social : null}
                    replyingTo={e.type === "reply" ? author.username : null}
                    quoted={yours}
                  />
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
