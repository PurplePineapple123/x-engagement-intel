"use client";

import { Check, Copy, Download, Mail, MessageCircle, Phone, Send } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { Popover } from "@/components/ui/popover";
import type { AudienceItem } from "./audience-table";
import { canFindEmail, canFindLinkedIn, EmailChip, emailButtonInbox, emailState, FindFieldButton, LinkedInChip, noEmailText, type EnrichConfig, type EnrichmentView } from "./enrich";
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
export function ContactRows({
  r,
  e,
  config,
}: {
  r: Pick<AudienceItem, "account_id" | "website" | "bio" | "ai_company" | "source" | "protected">;
  e: EnrichmentView | null;
  config?: EnrichConfig;
}) {
  const site = websiteFor(r);
  const s = e ? emailState(e) : null;
  const canLook = config && r.source === "live" && !r.protected;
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
        ) : canLook && (!s || !e || canFindEmail(s, e.domain, e)) ? (
          <>
            {s && emailButtonInbox(s) && <span className="text-xs text-muted-foreground">No personal email</span>}
            <FindFieldButton id={r.account_id} field="email" config={config} enriched={Boolean(e)} inbox={Boolean(s && emailButtonInbox(s))} />
          </>
        ) : (
          <span className="text-xs text-muted-foreground">{s ? noEmailText(s, e?.domain ?? null) : "Not looked up"}</span>
        )}
      </dd>

      <dt className="text-xs text-muted-foreground">LinkedIn</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2">
        {e?.linkedin_url ? (
          <LinkedInChip url={e.linkedin_url} />
        ) : canLook && canFindLinkedIn(e) ? (
          <FindFieldButton id={r.account_id} field="linkedin" config={config} enriched={Boolean(e)} />
        ) : (
          <span className="text-xs text-muted-foreground">{e ? noLinkedInText(e) : "Not looked up"}</span>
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
  // Email, first and last name and company first, under the names outreach tools (Instantly, Smartlead,
  // Apollo, Mailchimp) map on their own when you import the file.
  const head = [
    "Email",
    "First Name",
    "Last Name",
    "Company Name",
    "Name",
    "Handle",
    "X profile",
    "Followers",
    "Role",
    "Website",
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
    const [first, last] = personName(r, e);
    return [
      e?.email,
      first,
      last,
      e?.company_name ?? r.ai_company,
      r.name,
      r.username,
      `https://x.com/${r.username}`,
      r.followers,
      r.ai_role,
      site,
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

/** First and last name for outreach: what enrichment read, else their X display name when it looks like one. */
export function personName(r: Pick<AudienceItem, "name">, e: EnrichmentView | null): [string, string] {
  if (e?.first_name) return [e.first_name, e.last_name ?? ""];
  const parts = (r.name ?? "").split(/[|@(•·,]/)[0].replace(/[^\p{L}\s'-]/gu, " ").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return ["", ""];
  return [parts[0], parts.length > 1 ? parts[parts.length - 1] : ""];
}

/** The rows that have an email, and their addresses (each once). */
export function withEmail(rows: AudienceItem[], parse: (r: AudienceItem) => EnrichmentView | null) {
  const have = rows.filter((r) => parse(r)?.email);
  const emails = [...new Set(have.map((r) => parse(r)!.email!.toLowerCase()))];
  return { rows: have, emails };
}

const people = (k: number) => `${k} ${k === 1 ? "person" : "people"}`;
const stamp = () => new Date().toISOString().slice(0, 10);

/**
 * Export menu for the toolbar and the selection bar. People with an email come first (CSV or copy the
 * addresses), so getting emails out never means exporting everyone; "everything shown" is still there.
 */
export function CsvButton({ rows, parse, label, className }: { rows: AudienceItem[]; parse: (r: AudienceItem) => EnrichmentView | null; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const mail = withEmail(rows, parse);
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  const item = "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm hover:bg-muted disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";
  const copy = async () => {
    await navigator.clipboard.writeText(mail.emails.join(", "));
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setOpen(false);
    }, 900);
  };
  return (
    <>
      <button ref={anchor} type="button" disabled={!rows.length} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} className={cn(className ?? control)}>
        <Download />
        {label ?? "Export"}
      </button>
      <Popover anchor={anchor} open={open} onClose={close} role="menu" className="w-72 rounded-xl border border-border bg-card p-1.5 shadow-lg">
        <p className="px-2.5 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">People with an email</p>
        <button
          type="button"
          role="menuitem"
          disabled={!mail.rows.length}
          onClick={() => {
            downloadCsv(`leads-with-email-${stamp()}.csv`, leadsCsv(mail.rows, parse));
            setOpen(false);
          }}
          className={item}
        >
          <Download />
          <span className="flex-1">Download CSV</span>
          <span className="text-xs text-muted-foreground tabular-nums">{people(mail.rows.length)}</span>
        </button>
        <button type="button" role="menuitem" disabled={!mail.emails.length} onClick={copy} className={item}>
          {copied ? <Check className="!text-emerald-600" /> : <Copy />}
          <span className="flex-1">{copied ? "Copied" : "Copy emails"}</span>
          <span className="text-xs text-muted-foreground tabular-nums">{n(mail.emails.length, "email")}</span>
        </button>
        {!mail.rows.length && <p className="px-2.5 pb-1 text-xs text-muted-foreground">None of these have an email yet. Use Find email on a lead first.</p>}
        <div className="my-1 h-px bg-border" />
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            downloadCsv(`leads-${stamp()}.csv`, leadsCsv(rows, parse));
            setOpen(false);
          }}
          className={item}
        >
          <Download />
          <span className="flex-1">Everyone shown, as CSV</span>
          <span className="text-xs text-muted-foreground tabular-nums">{people(rows.length)}</span>
        </button>
      </Popover>
    </>
  );
}

/** "Copy N emails" for the selection bar: the selected people's addresses, ready to paste into BCC or an outreach tool. */
export function CopyEmailsButton({ rows, parse, className }: { rows: AudienceItem[]; parse: (r: AudienceItem) => EnrichmentView | null; className?: string }) {
  const [copied, setCopied] = useState(false);
  const { emails } = withEmail(rows, parse);
  if (!emails.length) return null;
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(emails.join(", "));
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      title={emails.join(", ")}
      className={className}
    >
      {copied ? <Check /> : <Copy />}
      {copied ? "Copied" : `Copy ${emails.length === 1 ? "email" : `${emails.length} emails`}`}
    </button>
  );
}
