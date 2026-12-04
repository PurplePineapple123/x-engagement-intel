/** Shared by server and client code: find a lead's website from their X profile. */
export function websiteFor(p: { website: string | null; bio: string | null }): string | null {
  const raw = p.website ?? p.bio?.match(/https?:\/\/[^\s)]+|(?:[a-z0-9-]+\.)+(?:com|io|co|ai|app|so|dev|net|org)\b[^\s)]*/i)?.[0] ?? null;
  if (!raw) return null;
  const clean = raw.replace(/[.,;:!?'")\]]+$/, "");
  return /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
}

export const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
};

/** X handles a person @-mentions in their bio (founders usually tag their company), excluding their own. */
export function bioHandles(p: { bio: string | null; username: string }, max = 3): string[] {
  const out: string[] = [];
  for (const m of p.bio?.matchAll(/(?:^|[^\w@.])@([A-Za-z0-9_]{1,15})\b/g) ?? []) {
    const h = m[1];
    if (h.toLowerCase() === p.username.toLowerCase() || out.some((o) => o.toLowerCase() === h.toLowerCase())) continue;
    out.push(h);
    if (out.length >= max) break;
  }
  return out;
}
