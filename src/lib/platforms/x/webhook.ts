import "server-only";
import crypto from "node:crypto";
import { one, q } from "@/lib/db";
import { env, gates } from "@/lib/config";
import { recordCall } from "@/lib/costs";
import { timingSafeEqualStr } from "@/lib/crypto";
import { deletePostAndEngagement, storeEngagement } from "@/lib/data";
import { mapUser, type XPost, type XUser } from "./map";
import type { EngagementType } from "../types";

/** CRC challenge: HMAC-SHA256(client secret, crc_token), base64, prefixed "sha256=". */
export function crcResponse(crcToken: string): { response_token: string } | null {
  if (!/^[A-Za-z0-9_-]{48}$/.test(crcToken)) return null;
  const h = crypto.createHmac("sha256", env.clientSecret()).update(crcToken).digest("base64");
  return { response_token: `sha256=${h}` };
}

/** Verifies X-Twitter-Webhooks-Signature-OAuth2 over the raw body (constant-time compare). */
export function verifySignature(rawBody: string, header: string | null): boolean {
  if (!header || !env.clientSecret()) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", env.clientSecret()).update(rawBody).digest("base64");
  return timingSafeEqualStr(expected, header);
}

interface ActivityEnvelope {
  data?: {
    event_uuid?: string;
    event_type?: string;
    created_at?: string;
    filter?: { user_id?: string; direction?: string };
    tag?: string;
    payload?: Record<string, unknown> & Partial<XPost>;
    includes?: { users?: XUser[]; tweets?: XPost[] };
  };
}

export type WebhookOutcome = "duplicate" | "discarded_gate_off" | "ignored" | "stored" | "revoked" | "deleted" | "malformed";

export async function handleActivityEvent(body: ActivityEnvelope): Promise<WebhookOutcome> {
  const d = body.data;
  if (!d?.event_uuid || !d.event_type) return "malformed";

  // Idempotency: claim the event id first; a redelivery loses the race and is skipped.
  const claimed = await q("INSERT INTO webhook_events (event_id, event_type, outcome) VALUES ($1,$2,'processing') ON CONFLICT DO NOTHING RETURNING event_id", [
    d.event_uuid,
    d.event_type,
  ]);
  if (!claimed.length) return "duplicate";

  const outcome = await process(d);
  await q("UPDATE webhook_events SET outcome = $2 WHERE event_id = $1", [d.event_uuid, outcome]);
  return outcome;
}

async function process(d: NonNullable<ActivityEnvelope["data"]>): Promise<WebhookOutcome> {
  const type = d.event_type!;

  // Revocation and deletion are always honoured, even with collection disabled.
  if (type === "oauth.revoke") {
    // Forget the tokens of the user who revoked; if the event doesn't say who, forget everyone's to be safe.
    const pl = (d.payload ?? {}) as { user_id?: string; target_user_id?: string };
    const who = pl.user_id ?? pl.target_user_id ?? (d as { for_user_id?: string }).for_user_id;
    if (who) await q("UPDATE users SET access_token_enc=NULL, refresh_token_enc=NULL, expires_at=NULL WHERE id = $1", [who]);
    else await q("UPDATE users SET access_token_enc=NULL, refresh_token_enc=NULL, expires_at=NULL");
    return "revoked";
  }
  if (type === "post.delete") {
    const id = (d.payload?.id as string | undefined) ?? (d.payload?.tweet_id as string | undefined);
    if (id) await deletePostAndEngagement(id);
    return "deleted";
  }

  if (!gates.activityApi()) return "discarded_gate_off";
  // Which user is this event for? The author of the post that was engaged with.
  const authorOf = (pl: Record<string, unknown>) => {
    const refs = (pl.referenced_tweets as { id: string }[] | undefined)?.map((r) => r.id) ?? [];
    return (pl.liked_tweet_author_id as string | undefined) ?? (refs.length ? (d.includes?.tweets ?? []).find((t) => refs.includes(t.id))?.author_id : undefined);
  };
  let me: { platform_user_id: string; username: string } | undefined;
  const pl = (d.payload ?? {}) as Record<string, unknown>;
  let authorId = authorOf(pl);
  if (!authorId) {
    const refs = (pl.referenced_tweets as { id: string }[] | undefined)?.map((r) => `x:${r.id}`) ?? [];
    if (refs.length) authorId = (await one<{ owner_id: string }>("SELECT owner_id FROM posts WHERE id = ANY($1::text[]) AND owner_id IS NOT NULL", [refs]))?.owner_id;
  }
  if (authorId) me = await one<{ platform_user_id: string; username: string }>("SELECT id AS platform_user_id, username FROM users WHERE id = $1 AND access_token_enc IS NOT NULL", [authorId]);
  if (!me) return "ignored";

  const users = new Map((d.includes?.users ?? []).map((u) => [u.id, u]));
  const tweets = new Map((d.includes?.tweets ?? []).map((t) => [t.id, t]));
  let engagerId: string | undefined;
  let targetPostId: string | undefined;
  let kind: EngagementType | undefined;
  let text: string | null = null;
  let refPostId: string | null = null;

  if (type === "like.create") {
    const p = d.payload as { liking_user_id?: string; liked_tweet_id?: string; liked_tweet_author_id?: string };
    if (p.liked_tweet_author_id !== me.platform_user_id) return "ignored"; // only inbound likes on my posts
    engagerId = p.liking_user_id;
    targetPostId = p.liked_tweet_id;
    kind = "like";
  } else if (type === "post.reply.create" || type === "post.quote.create" || type === "post.repost.create") {
    const p = d.payload as XPost & { referenced_tweets?: { type: string; id: string }[] };
    const refType = type === "post.reply.create" ? "replied_to" : type === "post.quote.create" ? "quoted" : "retweeted";
    targetPostId = p.referenced_tweets?.find((r) => r.type === refType)?.id;
    engagerId = p.author_id;
    kind = type === "post.reply.create" ? "reply" : type === "post.quote.create" ? "quote" : "repost";
    if (kind !== "repost") {
      text = p.text ?? null;
      refPostId = p.id ?? null;
    }
  } else {
    return "ignored";
  }

  if (!engagerId || !targetPostId || engagerId === me.platform_user_id) return "ignored";
  const user = users.get(engagerId);
  if (!user) return "ignored"; // no profile in the payload: never make a paid follow-up lookup automatically

  const postId = `x:${targetPostId}`;
  const t = tweets.get(targetPostId);
  await q(
    `INSERT INTO posts (id, platform, platform_post_id, author_id, text, url, created_at, source, owner_id)
     VALUES ($1, 'x', $2, $3, $4, $5, $6, 'live', $3) ON CONFLICT (id) DO NOTHING`,
    [postId, targetPostId, me.platform_user_id, t?.text ?? "(post not synced yet)", `https://x.com/${me.username}/status/${targetPostId}`, t?.created_at ?? new Date().toISOString()],
  );

  await recordCall({ platform: "x", mode: "live", endpoint: `EVENT ${type}`, status: 200, usage: { events: 1 }, eventType: type, postId, ownerId: me.platform_user_id });
  await storeEngagement(postId, [{ type: kind, profile: mapUser(user), occurredAt: d.created_at ?? null, text, refPostId }], "live", "activity_event");
  return "stored";
}
