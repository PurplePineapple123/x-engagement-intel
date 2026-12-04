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

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
/** X returns post text HTML-escaped (&amp;, &gt;); show it as people wrote it. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Post text the way X shows it: entities decoded and the trailing t.co links dropped
 * (X appends those for attached media and quoted posts, which we render inline instead).
 */
export function tweetText(s: string | null | undefined): string {
  if (!s) return "";
  return decodeEntities(s)
    .replace(/(\s*(https:\/\/t\.co\/\w+|https?:\/\/(www\.)?(x|twitter)\.com\/\w+\/status\/\d+\S*))+\s*$/, "")
    .trim();
}

/** "5m", "3h", "Nov 29" or "Nov 29, 2025", the way X dates a post in the timeline. */
export function tweetDate(iso: string, now = Date.now()): string {
  const t = new Date(iso);
  const mins = Math.round((now - t.getTime()) / 60_000);
  if (mins >= 0 && mins < 60) return `${Math.max(1, mins)}m`;
  if (mins >= 0 && mins < 24 * 60) return `${Math.round(mins / 60)}h`;
  const sameYear = t.getFullYear() === new Date(now).getFullYear();
  return t.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}
