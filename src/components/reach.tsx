"use client";

import { Download, Mail, MessageCircle, Phone, Send } from "lucide-react";
import type { AudienceItem } from "./audience-table";
import { canFindEmail, canFindLinkedIn, EmailChip, emailState, EnrichButton, FindEmailButton, FindLinkedInButton, LinkedInChip, noEmailText, type EnrichConfig, type EnrichmentView } from "./enrich";
import { LinkedInLogo, XLogo } from "./verdict";
import { cn } from "@/lib/utils";
import { control } from "@/components/ui/control";
import { domainOf, websiteFor } from "@/lib/web";

/** Link to someone's reply or quote; falls back to an X search for rows imported before post ids were stored. */
export function writeHref(username: string, w: { type: string; id: string | null; post: string }) {
  if (w.id) return `https://x.com/${username}/status/${w.id}`;
  const postNum = w.post.split(":").pop() ?? w.post;
  const q = w.type === "reply" ? `from:${username} conversation_id:${postNum}` : `from:${username} url:${postNum}`;
  return `https://x.com/search?q=${encodeURIComponent(q)}&f=live`;
}

/** X's DM composer, addressed to them. Whether it opens depends on their DM settings. */
export const dmHref = (accountId: string) => `https://x.com/messages/compose?recipient_id=${encodeURIComponent(accountId.replace(/^x:/, ""))}`;

/** Where "Reply on X" goes: their latest reply or quote to you, else a new post that mentions them. */
export function replyTarget(r: AudienceItem): { href: string; label: string } {
  const w = r.writes?.find((x) => x.id) ?? r.writes?.[0];
  if (w) return { href: writeHref(r.username, w), label: w.type === "quote" ? "Reply to their quote" : "Reply on X" };
  return { href: `https://x.com/intent/post?text=${encodeURIComponent(`@${r.username} `)}`, label: "Mention on X" };
}

const outline =
  "inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3.5 text-sm font-medium text-foreground hover:bg-muted [&_svg]:size-4";

/**
 * The quick view's contact block, modelled on a CRM side panel: where they work, their email
 * (with Copy, Email, or Find email when we don't have it), phone (not wired yet).
 */
export function ContactRows({ r, e, config }: { r: AudienceItem; e: EnrichmentView | null; config?: EnrichConfig }) {
  const site = websiteFor(r);
  const s = e ? emailState(e) : null;
  const canEnrich = config && r.source === "live" && !r.protected;
  return (
    <dl className="mt-4 grid grid-cols-[88px_1fr] items-center gap-x-3 gap-y-2.5 text-sm">
      <dt className="text-xs text-muted-foreground">Works at</dt>
      <dd className="min-w-0 truncate">
        {e?.company_name || r.ai_company ? <span className="font-medium">{e?.company_name ?? r.ai_company}</span> : <span className="text-muted-foreground">Unknown</span>}
        {(e?.domain ?? (site && domainOf(site))) && <span className="text-muted-foreground"> · {e?.domain ?? domainOf(site!)}</span>}
      </dd>

      <dt className="text-xs text-muted-foreground">Email</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2">
        {s?.email ? (
          <EmailChip s={s} />
        ) : s && e ? (
          <>
            <span className="text-xs text-muted-foreground">{noEmailText(s, e.domain)}</span>
            {canFindEmail(s, e.domain) && <FindEmailButton id={r.account_id} config={config} label={s.kind === "not_found" ? "Try company inbox" : "Find email"} />}
          </>
        ) : canEnrich ? (
          <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
            <EnrichButton ids={[r.account_id]} config={config} label="Enrich to find it" size="xs" />
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Not looked up</span>
        )}
      </dd>

      <dt className="text-xs text-muted-foreground">LinkedIn</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2">
        {e?.linkedin_url ? (
          <LinkedInChip url={e.linkedin_url} />
        ) : e ? (
          <>
            <span className="text-xs text-muted-foreground">{noLinkedInText(e)}</span>
            {canFindLinkedIn(e) && <FindLinkedInButton id={r.account_id} config={config} />}
          </>
        ) : (
          <span className="text-xs text-muted-foreground">Not looked up</span>
        )}
      </dd>

      <dt className="text-xs text-muted-foreground">Phone</dt>
      <dd>
        <span
          className="inline-flex h-7 cursor-not-allowed items-center gap-1.5 rounded-full border border-dashed border-border px-2.5 text-xs text-muted-foreground"
          title="Phone lookup needs a data provider. Coming soon."
        >
          <Phone className="size-3" /> Find phone · coming soon
        </span>
      </dd>
    </dl>
  );
}

function noLinkedInText(e: EnrichmentView) {
  switch (e.linkedin_outcome) {
    case "not_found":
      return "No LinkedIn match found";
    case "not_passed":
      return "Not looked up: they didn't pass your rules";
    case "off":
      return "LinkedIn lookup is off";
    default:
      return "Not looked up";
  }
}

/** The quick view's footer: ways to reach them. You write and send everything yourself. */
export function ReachBar({ r, e }: { r: AudienceItem; e: EnrichmentView | null }) {
  if (r.source !== "live") return null;
  const reply = replyTarget(r);
  const email = e?.email;
  return (
    <div className="shrink-0 border-t border-border px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <a href={reply.href} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-full bg-foreground px-4 text-sm font-medium text-background hover:bg-foreground/90">
          <XLogo className="size-3.5" />
          {reply.label}
        </a>
        <a href={dmHref(r.account_id)} target="_blank" rel="noreferrer" className={outline} title="Opens X's message composer. Works if they accept DMs from you.">
          <Send /> DM on X
        </a>
        {email && (
          <a href={`mailto:${email}`} className={outline}>
            <Mail /> Email
          </a>
        )}
        {e?.linkedin_url && (
          <a href={e.linkedin_url} target="_blank" rel="noreferrer" className={outline} title="Opens their LinkedIn profile">
            <LinkedInLogo className="text-[#0A66C2]" /> LinkedIn
          </a>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">Nothing is sent for you. These open X, LinkedIn or your mail app.</p>
    </div>
  );
}

/** Card-sized version of the reach actions: DM on X as a quiet icon. */
export function DmIcon({ r, className }: { r: AudienceItem; className?: string }) {
  return (
    <a href={dmHref(r.account_id)} target="_blank" rel="noreferrer" aria-label="DM on X" className={className}>
      <MessageCircle className="size-3.5" />
    </a>
  );
}

// ---------- CSV ----------

const SIGNAL_LABEL: Record<string, string> = { follow: "followed", reply: "replied", quote: "quoted", repost: "reposted", like: "liked" };

function cell(v: unknown) {
  const s = v == null ? "" : String(v);
  // Quote everything that needs it, and defuse spreadsheet formulas.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The leads as a CSV: who they are, their company, email, verdict, score, signals and how to reach them. */
export function leadsCsv(rows: AudienceItem[], parse: (r: AudienceItem) => EnrichmentView | null) {
  const head = [
    "Name",
    "Handle",
    "X profile",
    "Followers",
    "Role",
    "Company",
    "Website",
    "Email",
    "Email type",
    "LinkedIn",
    "Verdict",
    "AI score",
    "Fit (enrichment)",
    "Enrichment score",
    "Signals",
    "Reach them",
    "DM link",
    "Why",
    "Bio",
    "First seen",
    "Last seen",
  ];
  const lines = rows.map((r) => {
    const e = parse(r);
    const site = e?.domain ? `https://${e.domain}` : websiteFor(r);
    const verdict = r.user_verdict ?? r.ai_verdict;
    return [
      r.name,
      r.username,
      `https://x.com/${r.username}`,
      r.followers,
      r.ai_role,
      e?.company_name ?? r.ai_company,
      site,
      e?.email,
      e?.email ? (e.email_kind === "inbox" ? "company inbox" : "person") : "",
      e?.linkedin_url,
      verdict === "not" ? "not a fit" : verdict,
      r.ai_score,
      e ? { passed: "passed", below_threshold: "below pass score", discarded: "ruled out", no_website: "no website", error: "" }[e.status] : "",
      e && e.status !== "error" ? Math.round(e.total_score * 10) / 10 : "",
      r.types
        .split(",")
        .filter(Boolean)
        .map((t) => SIGNAL_LABEL[t] ?? t)
        .join(", "),
      [e?.email && "Email", "DM on X", e?.linkedin_url && "LinkedIn"].filter(Boolean).join(", "),
      r.source === "live" ? dmHref(r.account_id) : "",
      r.ai_reason,
      r.bio?.replace(/\s+/g, " "),
      r.first_seen?.slice(0, 10),
      r.last_seen?.slice(0, 10),
    ]
      .map(cell)
      .join(",");
  });
  return [head.join(","), ...lines].join("\r\n");
}

export function downloadCsv(name: string, csv: string) {
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Toolbar button: downloads what's on screen (after filters), or just the selection when there is one. */
export function CsvButton({ rows, parse, label, className }: { rows: AudienceItem[]; parse: (r: AudienceItem) => EnrichmentView | null; label?: string; className?: string }) {
  return (
    <button
      type="button"
      disabled={!rows.length}
      onClick={() => downloadCsv(`leads-${new Date().toISOString().slice(0, 10)}.csv`, leadsCsv(rows, parse))}
      title={`Download ${rows.length} lead${rows.length === 1 ? "" : "s"} as CSV`}
      className={cn(className ?? control)}
    >
      <Download />
      {label ?? "CSV"}
    </button>
  );
}
