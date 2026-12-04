/** Shared by server and client: the ICP fields the AI may propose changes to, and a small word/line diff to show them. */

export const ICP_FIELDS = [
  { key: "product_description", label: "Product description", list: false },
  { key: "icp", label: "Ideal customer profile", list: false },
  { key: "industries", label: "Relevant industries", list: true },
  { key: "buyer_roles", label: "Buyer roles", list: true },
  { key: "secondary_relationships", label: "Secondary relationships", list: true },
  { key: "exclusions", label: "Exclusion criteria", list: false },
  { key: "enrich_rules", label: "Enrichment rules", list: true },
  { key: "enrich_keywords", label: "Post keywords", list: false },
] as const;

export type IcpKey = (typeof ICP_FIELDS)[number]["key"];
/** Every field as text; list fields are one item per line, the way the form edits them. */
export type IcpFields = Record<IcpKey, string>;

export interface IcpChange {
  field: IcpKey;
  value: string;
  why: string;
}

export interface IcpProposal {
  source: "edit" | "recalibrate" | "website";
  summary: string;
  changes: IcpChange[];
  costUsd: number;
}

export type DiffPart = { kind: "same" | "add" | "del"; text: string };

/** Longest-common-subsequence diff over tokens (words for prose, lines for lists). */
export function diff(before: string, after: string, byLine: boolean): DiffPart[] {
  const split = (s: string) => (byLine ? s.split("\n").map((l) => l.trim()).filter(Boolean) : s.split(/(\s+)/).filter((t) => t !== ""));
  const a = split(before);
  const b = split(after);
  // Big inputs fall back to a plain replace; ICP fields are short so this rarely triggers.
  if (a.length * b.length > 250_000) return [...(before ? [{ kind: "del" as const, text: before }] : []), ...(after ? [{ kind: "add" as const, text: after }] : [])];
  const dp = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out: DiffPart[] = [];
  const push = (kind: DiffPart["kind"], text: string) => {
    const last = out[out.length - 1];
    if (!byLine && last && last.kind === kind) last.text += text;
    else out.push({ kind, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) push("del", a[i++]);
    else push("add", b[j++]);
  }
  while (i < a.length) push("del", a[i++]);
  while (j < b.length) push("add", b[j++]);
  return out;
}

export const sameValue = (a: string, b: string, byLine: boolean) =>
  byLine ? a.split("\n").map((s) => s.trim()).filter(Boolean).join("\n") === b.split("\n").map((s) => s.trim()).filter(Boolean).join("\n") : a.trim() === b.trim();
