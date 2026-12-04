import Link from "next/link";
import type { ReactNode } from "react";
import type { PostMedia } from "@/lib/platforms/types";
import { tweetDate, tweetText } from "@/lib/web";
import { Avatar } from "./avatar";
import { MediaGrid, RichText } from "./x-post-card";

export interface TweetAuthor {
  name: string | null;
  username: string;
  avatarUrl: string | null;
  /** In-app link for the avatar and name (a person page); defaults to their X profile. */
  href?: string;
}

function AuthorLink({ author, className, children }: { author: TweetAuthor; className?: string; children: ReactNode }) {
  return author.href ? (
    <Link href={author.href} className={className}>
      {children}
    </Link>
  ) : (
    <a href={`https://x.com/${author.username}`} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  );
}

/** A post laid out like an X timeline entry: avatar on the left, name · @handle · date, text, media, then any quoted post. */
export function Tweet(props: {
  author: TweetAuthor;
  text: string | null;
  media?: PostMedia[];
  createdAt: string | null;
  /** Link to the post on X (the date links there). */
  url?: string | null;
  /** Small grey line above the post, e.g. "Liked your post". */
  social?: ReactNode;
  /** "Replying to @you" line under the name. */
  replyingTo?: string | null;
  /** An embedded post (see EmbeddedTweet). */
  quoted?: ReactNode;
  /** Text clamp for list rows. */
  clamp?: boolean;
  footer?: ReactNode;
  /** Where clicking the media goes (defaults to the post on X). */
  mediaHref?: string;
}) {
  const text = tweetText(props.text);
  return (
    <article className="min-w-0">
      {props.social && <div className="mb-1 ml-[52px] flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground">{props.social}</div>}
      <div className="flex gap-3">
        <AuthorLink author={props.author} className="shrink-0 self-start rounded-full hover:opacity-90">
          <Avatar src={props.author.avatarUrl} name={props.author.username} size={40} />
        </AuthorLink>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-baseline gap-1 text-[15px] leading-5">
            <AuthorLink author={props.author} className="truncate font-bold hover:underline">
              {props.author.name ?? props.author.username}
            </AuthorLink>
            <a href={`https://x.com/${props.author.username}`} target="_blank" rel="noreferrer" className="truncate text-muted-foreground hover:underline">
              @{props.author.username}
            </a>
            {props.createdAt && (
              <>
                <span className="text-muted-foreground">·</span>
                {props.url ? (
                  <a href={props.url} target="_blank" rel="noreferrer" className="shrink-0 text-muted-foreground hover:underline" title={new Date(props.createdAt).toLocaleString()}>
                    {tweetDate(props.createdAt)}
                  </a>
                ) : (
                  <span className="shrink-0 text-muted-foreground">{tweetDate(props.createdAt)}</span>
                )}
              </>
            )}
          </div>
          {props.replyingTo && (
            <div className="text-[15px] text-muted-foreground">
              Replying to <span className="text-sky-600">@{props.replyingTo}</span>
            </div>
          )}
          {text && (
            <p className={`mt-0.5 text-[15px] leading-5 break-words whitespace-pre-line ${props.clamp ? "line-clamp-4" : ""}`}>
              <RichText text={text} />
            </p>
          )}
          {props.media && props.media.length > 0 && <MediaGrid media={props.media} href={props.mediaHref ?? props.url ?? "#"} compact />}
          {props.quoted && <div className="mt-3">{props.quoted}</div>}
          {props.footer}
        </div>
      </div>
    </article>
  );
}

/** A post embedded inside another, like a quoted post on X. */
export function EmbeddedTweet(props: { author: TweetAuthor; text: string; media?: PostMedia[]; createdAt: string; href: string; external?: boolean }) {
  const text = tweetText(props.text);
  const media = props.media ?? [];
  const inner = (
    <>
      <div className="flex min-w-0 items-center gap-1.5 text-[15px] leading-5">
        <Avatar src={props.author.avatarUrl} name={props.author.username} size={20} />
        <span className="truncate font-bold">{props.author.name ?? props.author.username}</span>
        <span className="truncate text-muted-foreground">@{props.author.username}</span>
        <span className="text-muted-foreground">·</span>
        <span className="shrink-0 text-muted-foreground">{tweetDate(props.createdAt)}</span>
      </div>
      <div className="mt-1 flex gap-3">
        <p className="line-clamp-3 min-w-0 flex-1 text-[15px] leading-5 break-words whitespace-pre-line">{text}</p>
        {media[0] && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media[0].url} alt="" loading="lazy" className="size-16 shrink-0 rounded-lg border border-border object-cover" />
        )}
      </div>
    </>
  );
  const cls = "block rounded-2xl border border-border px-3 py-2.5 transition-colors hover:bg-muted/40";
  return props.external ? (
    <a href={props.href} target="_blank" rel="noreferrer" className={cls}>
      {inner}
    </a>
  ) : (
    <Link href={props.href} className={cls}>
      {inner}
    </Link>
  );
}
