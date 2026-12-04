import "server-only";
import { assertWithinBudget, recordCall } from "@/lib/costs";
import { q } from "@/lib/db";
import type { Usage } from "../types";
import { X_API } from "./fields";
import { accessToken } from "./oauth";

export class XApiError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    public rateLimit: { remaining?: string; reset?: string },
  ) {
    super(`X API ${status}: ${JSON.stringify(body)}`);
  }
}

export interface XResponse<T> {
  data?: T;
  includes?: { users?: unknown[]; tweets?: unknown[]; media?: unknown[] };
  meta?: { next_token?: string; result_count?: number };
  errors?: unknown[];
}

// docs.x.com (Dec 2026) names the field param `post.fields`; older docs use `tweet.fields`.
// We try the documented name first and fall back once on a 400 that rejects it.
let postFieldsParam: "post.fields" | "tweet.fields" = "post.fields";

/**
 * One metered GET against the X API.
 * - `maxCostUsd` is the worst case for this request and is checked against the remaining budget first.
 * - `usage` converts the actual response into billable units for the cost ledger.
 */
export async function xGet<T>(
  path: string,
  params: Record<string, string | undefined>,
  opts: {
    maxCostUsd: number;
    /** What `data` holds: users, posts, or the app owner's own posts (owned-read rate). Includes are classified automatically. */
    bill: "user" | "post" | "owned";
    postId?: string;
    note?: string;
  },
): Promise<XResponse<T>> {
  await assertWithinBudget(opts.maxCostUsd);
  const token = await accessToken();

  for (let attempt = 0; attempt < 2; attempt++) {
    const url = new URL(X_API + path);
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined) continue;
      url.searchParams.set(k === "post.fields" ? postFieldsParam : k, v);
    }
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    const body = (await res.json().catch(() => ({}))) as XResponse<T>;
    const rateLimit = {
      remaining: res.headers.get("x-rate-limit-remaining") ?? undefined,
      reset: res.headers.get("x-rate-limit-reset") ?? undefined,
    };

    if (res.status === 400 && attempt === 0 && "post.fields" in params && JSON.stringify(body).includes(postFieldsParam)) {
      postFieldsParam = postFieldsParam === "post.fields" ? "tweet.fields" : "post.fields";
      continue;
    }

    // X bills only successful responses that return data, per resource, once per UTC day.
    const billed = res.ok ? await billNew(body, opts.bill) : { usage: {}, dup: 0 };
    await recordCall({
      platform: "x",
      mode: "live",
      endpoint: `GET ${path.replace(/\d{5,}/g, ":id")}`,
      status: res.status,
      usage: billed.usage,
      dupResources: billed.dup,
      postId: opts.postId,
      note: opts.note,
    });

    if (res.status === 429) throw new XApiError(429, { message: "Rate limited. Retry after reset; this app never works around limits.", ...body }, rateLimit);
    if (!res.ok) throw new XApiError(res.status, body, rateLimit);
    return body;
  }
  throw new Error("unreachable");
}

export const countIncludes = (r: XResponse<unknown>) => ({
  users: r.includes?.users?.length ?? 0,
  tweets: r.includes?.tweets?.length ?? 0,
});

export const len = (d: unknown) => (Array.isArray(d) ? d.length : d ? 1 : 0);

type Kind = "user" | "post" | "media";

/** Every billable resource in a response: the data itself plus expanded users, posts and media. */
export function resourcesOf(r: XResponse<unknown>, bill: "user" | "post" | "owned"): Record<Kind, string[]> {
  const ids = (xs: unknown[] | undefined, key: "id" | "media_key") =>
    (xs ?? []).map((x) => (x as Record<string, unknown>)?.[key]).filter((v): v is string => typeof v === "string");
  const data = Array.isArray(r.data) ? r.data : r.data ? [r.data] : [];
  const out: Record<Kind, string[]> = { user: [], post: [], media: [] };
  out[bill === "user" ? "user" : "post"].push(...ids(data, "id"));
  out.user.push(...ids(r.includes?.users, "id"));
  out.post.push(...ids(r.includes?.tweets, "id"));
  out.media.push(...ids(r.includes?.media, "media_key"));
  for (const k of Object.keys(out) as Kind[]) out[k] = [...new Set(out[k])];
  return out;
}

/**
 * X deduplicates resources within a UTC day ("soft guarantee"), so only resources this app has not
 * already pulled today are charged. Returns billable usage and how many were repeats.
 */
export async function billNew(r: XResponse<unknown>, bill: "user" | "post" | "owned", now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const all = resourcesOf(r, bill);
  const fresh: Record<Kind, number> = { user: 0, post: 0, media: 0 };
  let total = 0;
  for (const k of Object.keys(all) as Kind[]) {
    if (!all[k].length) continue;
    total += all[k].length;
    const rows = await q<{ rid: string }>(
      "INSERT INTO x_seen (day, kind, rid) SELECT $1, $2, x FROM unnest($3::text[]) AS x ON CONFLICT DO NOTHING RETURNING rid",
      [day, k, all[k]],
    );
    fresh[k] = rows.length;
  }
  // Keep the table to today and yesterday.
  await q("DELETE FROM x_seen WHERE day < $1", [new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10)]);
  const usage: Partial<Usage> = {
    userReads: fresh.user,
    mediaReads: fresh.media,
    ...(bill === "owned" ? { ownedReads: fresh.post } : { postReads: fresh.post }),
  };
  return { usage, dup: total - fresh.user - fresh.post - fresh.media };
}
