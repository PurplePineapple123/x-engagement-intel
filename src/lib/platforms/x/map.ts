import type { PlatformPost, PlatformProfile } from "../types";

export interface XUser {
  id: string;
  name?: string;
  username: string;
  description?: string;
  url?: string;
  entities?: { url?: { urls?: { expanded_url?: string; url?: string }[] } };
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
  public_metrics?: {
    like_count?: number;
    reply_count?: number;
    retweet_count?: number;
    quote_count?: number;
    impression_count?: number;
  };
}

export function mapUser(u: XUser): PlatformProfile {
  // Prefer the expanded URL over the t.co wrapper.
  const website = u.entities?.url?.urls?.[0]?.expanded_url ?? u.url ?? null;
  return {
    platformUserId: u.id,
    username: u.username,
    name: u.protected ? null : (u.name ?? null),
    bio: u.protected ? null : (u.description || null),
    website: u.protected ? null : website || null,
    avatarUrl: u.profile_image_url ?? null,
    followers: u.public_metrics?.followers_count ?? null,
    verified: Boolean(u.verified),
    protected: Boolean(u.protected),
  };
}

export function mapPost(p: XPost, username: string): PlatformPost {
  const m = p.public_metrics ?? {};
  return {
    platformPostId: p.id,
    authorId: p.author_id ?? "",
    text: p.text,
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
