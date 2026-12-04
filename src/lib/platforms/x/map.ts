import type { PlatformPost, PlatformProfile, PostMedia } from "../types";
import { decodeEntities } from "@/lib/web";

export interface XUser {
  id: string;
  name?: string;
  username: string;
  description?: string;
  url?: string;
  entities?: {
    url?: { urls?: { expanded_url?: string; url?: string }[] };
    description?: { urls?: { url: string; expanded_url?: string; display_url?: string }[] };
  };
  profile_image_url?: string;
  public_metrics?: { followers_count?: number };
  verified?: boolean;
  protected?: boolean;
}

export interface XPost {
  id: string;
  text: string;
  author_id?: string;
  created_at?: string;
  conversation_id?: string;
  attachments?: { media_keys?: string[] };
  entities?: { urls?: { url: string; expanded_url?: string; display_url?: string; media_key?: string }[] };
  /** Long posts (over 280 chars): `text` is cut off and the full text and its entities live here. */
  note_tweet?: { text: string; entities?: XPost["entities"] };
  public_metrics?: {
    like_count?: number;
    reply_count?: number;
    retweet_count?: number;
    quote_count?: number;
    impression_count?: number;
  };
}

/** The bio with X's t.co wrappers swapped for the real links, the way X shows it. */
export function expandBio(u: XUser): string {
  let text = u.description ?? "";
  for (const x of u.entities?.description?.urls ?? []) text = text.split(x.url).join(x.expanded_url ?? x.display_url ?? x.url);
  return text;
}

export function mapUser(u: XUser): PlatformProfile {
  // Prefer the expanded URL over the t.co wrapper.
  const website = u.entities?.url?.urls?.[0]?.expanded_url ?? u.url ?? null;
  return {
    platformUserId: u.id,
    username: u.username,
    name: u.protected ? null : (u.name ?? null),
    bio: u.protected ? null : expandBio(u) || null,
    website: u.protected ? null : website || null,
    avatarUrl: u.profile_image_url ?? null,
    followers: u.public_metrics?.followers_count ?? null,
    verified: Boolean(u.verified),
    protected: Boolean(u.protected),
  };
}

export interface XMedia {
  media_key: string;
  type: string;
  url?: string;
  preview_image_url?: string;
}

/** Readable post text: HTML entities decoded, media t.co links dropped, other t.co links expanded. */
export function cleanPostText(p: XPost): string {
  const long = p.note_tweet?.text ? p.note_tweet : null;
  let text = long?.text ?? p.text;
  // Media links only appear in the short entities, so strip those too.
  for (const u of [...(long?.entities?.urls ?? []), ...(p.entities?.urls ?? [])]) {
    const isMedia = Boolean(u.media_key) || /\/(photo|video)\/\d+$/.test(u.expanded_url ?? "");
    text = text.split(u.url).join(isMedia ? "" : (u.expanded_url ?? u.url));
  }
  return decodeEntities(text).replace(/[ \t]+$/gm, "").trim();
}

export function mapPost(p: XPost, username: string, media: XMedia[] = []): PlatformPost {
  const m = p.public_metrics ?? {};
  const byKey = new Map(media.map((x) => [x.media_key, x]));
  const attached: PostMedia[] = (p.attachments?.media_keys ?? [])
    .map((k) => byKey.get(k))
    .filter((x): x is XMedia => Boolean(x && (x.url || x.preview_image_url)))
    .map((x) => ({ type: x.type, url: (x.url ?? x.preview_image_url)! }));
  return {
    platformPostId: p.id,
    authorId: p.author_id ?? "",
    text: cleanPostText(p),
    media: attached,
    url: `https://x.com/${username}/status/${p.id}`,
    createdAt: p.created_at ?? new Date().toISOString(),
    impressions: m.impression_count ?? null,
    likes: m.like_count ?? 0,
    replies: m.reply_count ?? 0,
    reposts: m.retweet_count ?? 0,
    quotes: m.quote_count ?? 0,
  };
}

/** Accepts https://x.com/<user>/status/<id>, twitter.com URLs, or a bare numeric id. */
export function parsePostId(input: string): string | null {
  const s = input.trim();
  if (/^\d{1,19}$/.test(s)) return s;
  const m = s.match(/^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/[^/]+\/status(?:es)?\/(\d{1,19})/i);
  return m ? m[1] : null;
}
