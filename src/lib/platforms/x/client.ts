import "server-only";
import { assertWithinBudget, recordCall } from "@/lib/costs";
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
  opts: { maxCostUsd: number; usage: (r: XResponse<T>) => Partial<Usage>; postId?: string; note?: string },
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

    const usage = res.ok ? opts.usage(body) : {};
    await recordCall({ platform: "x", mode: "live", endpoint: `GET ${path.replace(/\d{5,}/g, ":id")}`, status: res.status, usage, postId: opts.postId, note: opts.note });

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
