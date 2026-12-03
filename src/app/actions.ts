"use server";

import { revalidatePath } from "next/cache";
import {
  activeBusiness,
  addOutcome,
  addPostByUrl,
  importEngagement,
  purgeXData,
  removeOutcome,
  resetSynthetic,
  saveBusiness,
  setActiveBusiness,
  setPostCategory,
  setReview,
  syncRecentPosts,
} from "@/lib/data";
import { disconnect } from "@/lib/platforms/x/oauth";
import { gates } from "@/lib/config";
import { scorePost, setUserVerdict, type Verdict } from "@/lib/scoring";

export type ActionResult = { ok: true; message?: string } | { ok: false; error: string };

async function run(fn: () => Promise<string | void> | string | void): Promise<ActionResult> {
  try {
    const message = (await fn()) ?? undefined;
    revalidatePath("/", "layout");
    return { ok: true, message };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function syncPostsAction(): Promise<ActionResult> {
  return run(async () => `Synced ${await syncRecentPosts(20)} posts.`);
}

export async function addPostAction(url: string): Promise<ActionResult> {
  return run(async () => {
    await addPostByUrl(url);
    return "Post added.";
  });
}

export async function importEngagementAction(postId: string): Promise<ActionResult> {
  return run(async () => {
    const n = await importEngagement(postId);
    if (!gates.autoQualification()) return `Imported ${n} engagement records.`;
    const s = await scorePost(postId, await activeBusiness());
    return `Imported ${n} engagement records and scored ${s.scored} people ($${s.costUsd.toFixed(3)} AI).`;
  });
}

export async function scorePostAction(postId: string, rescore = false): Promise<ActionResult> {
  return run(async () => {
    const s = await scorePost(postId, await activeBusiness(), { rescore });
    return `Scored ${s.scored} people ($${s.costUsd.toFixed(3)}).`;
  });
}

export async function userVerdictAction(accountId: string, verdict: Verdict | null): Promise<ActionResult> {
  return run(async () => setUserVerdict(accountId, (await activeBusiness()).id, verdict));
}

export async function setCategoryAction(postId: string, category: string): Promise<ActionResult> {
  return run(() => setPostCategory(postId, category).then(() => undefined));
}

export async function setReviewAction(
  accountId: string,
  patch: { classification?: string | null; status?: string; notes?: string },
): Promise<ActionResult> {
  return run(async () => setReview(accountId, (await activeBusiness()).id, patch));
}

export async function outcomeAction(accountId: string, kind: "conversation" | "opportunity", delta: 1 | -1): Promise<ActionResult> {
  return run(async () => {
    const id = (await activeBusiness()).id;
    await (delta > 0 ? addOutcome(accountId, id, kind) : removeOutcome(accountId, id, kind));
  });
}

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

export async function saveBusinessAction(form: FormData): Promise<ActionResult> {
  return run(async () => {
    const id = Number(form.get("id")) || null;
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new Error("Company name is required.");
    const newId = await saveBusiness({
      id,
      name,
      website: String(form.get("website") ?? "").trim() || null,
      product_description: String(form.get("product_description") ?? "").trim() || null,
      icp: String(form.get("icp") ?? "").trim() || null,
      industries: list(form.get("industries")),
      buyer_roles: list(form.get("buyer_roles")),
      secondary_relationships: list(form.get("secondary_relationships")),
      exclusions: String(form.get("exclusions") ?? "").trim() || null,
    });
    if (!id) await setActiveBusiness(newId);
    return "Saved.";
  });
}

export async function setActiveBusinessAction(id: number): Promise<ActionResult> {
  return run(() => setActiveBusiness(id).then(() => undefined));
}

export async function disconnectAction(): Promise<ActionResult> {
  return run(async () => {
    const r = await disconnect();
    return r.revoked
      ? "Disconnected and revoked the token."
      : "Disconnected and deleted local tokens. Also remove the app at x.com → Settings → Security → Connected apps.";
  });
}

export async function purgeLiveDataAction(): Promise<ActionResult> {
  return run(async () => {
    await purgeXData("live");
    return "Deleted all stored live X posts, profiles, engagement and reviews.";
  });
}

export async function resetSyntheticAction(): Promise<ActionResult> {
  return run(async () => {
    await resetSynthetic();
    await syncRecentPosts(20);
    return "Synthetic data reset.";
  });
}
