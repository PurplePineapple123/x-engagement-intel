"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { findEmailAction, findLinkedInAction } from "@/app/actions";
import { Building2, Check, ChevronRight, CircleDashed, Copy, Loader2, Mail, MailX, Search, Sparkles, TriangleAlert } from "lucide-react";
import { enrichRuns, useEnrichRuns, type Step } from "./enrich-runs";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { cn } from "@/lib/utils";
import { ICON_BUTTON, LinkedInLogo, Tip } from "./verdict";

export interface EnrichConfig {
  /** Why enrichment can't run (gate off, synthetic data), or null when it can. */
  blocked: string | null;
  estimate: { lines: { label: string; cost: number }[]; total: number };
  remaining: number;
  /** Hunter is wired up, so "Find email" can run. */
  emailLookup?: boolean;
  /** Price of one Hunter lookup that finds something. */
  emailCost?: number;
  /** People Data Labs is wired up, so "Find LinkedIn" can run. */
  linkedinLookup?: boolean;
  /** Price of one People Data Labs match. */
  linkedinCost?: number;
}

interface RuleHit {
  when: string;
  points: number;
  discard: boolean;
  evidence: string | null;
}

export interface EnrichmentView {
  status: "no_website" | "discarded" | "below_threshold" | "passed" | "error";
  domain: string | null;
  company_name: string | null;
  company_summary: string | null;
  rule_hits: RuleHit[];
  keyword_hits: string[];
  post_points: number;
  total_score: number;
  threshold: number;
  email: string | null;
  email_score: number | null;
  email_kind?: "person" | "inbox" | null;
  email_outcome?: "found" | "inbox" | "not_found" | "not_passed" | "off" | "no_domain" | "no_name";
  linkedin_url?: string | null;
  linkedin_outcome?: "found" | "not_found" | "not_passed" | "off";
  linkedin_source?: "profile" | "hunter" | "pdl" | null;
  steps: string[];
  cost_usd: number;
  error: string | null;
  site_error?: string | null;
}

/** Turns a raw provider error into one short line; the full text stays behind "Details". */
export function friendlyError(raw: string) {
  if (/firecrawl/i.test(raw)) return "Couldn't read their website.";
  if (/hunter/i.test(raw)) return "Email lookup failed.";
  if (/people data labs|linkedin/i.test(raw)) return "LinkedIn lookup failed.";
  if (/budget|spending limit/i.test(raw)) return raw;
  if (/anthropic|claude|overloaded/i.test(raw)) return "The AI check failed. Try again in a minute.";
  if (/X API/i.test(raw)) return "X didn't return their posts.";
  return "Something went wrong.";
}

/** Enrich one or more leads: first click shows the worst-case cost, second click runs it in the background. */
export function EnrichButton({
  ids,
  config,
  label = "Enrich",
  size = "sm",
}: {
  ids: string[];
  config: EnrichConfig;
  label?: string;
  /** "icon": a quiet icon-only button with a tooltip, for lead cards and the quick view. */
  size?: "sm" | "xs" | "icon";
}) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [batch, setBatch] = useState<string[]>([]);
  const runs = useEnrichRuns();
  const n = Math.min(ids.length, 25);
  const total = config.estimate.total * n;
  const over = total > config.remaining;
  const left = batch.filter((id) => runs.running.has(id)).length;
  const busy = left > 0;
  const run = () => {
    const todo = ids.slice(0, 25);
    setBatch(todo);
    setMsg(null);
    setOpen(false); // carries on in the background; progress shows on each card
    void enrichRuns.start(todo).then((err) => err && todo.length > 1 && setMsg(err));
  };
  const confirm = (
        <div className="absolute right-0 top-full z-20 mt-2 w-80 rounded-xl border border-border bg-card p-4 text-left text-xs shadow-xl">
          <div className="mb-2 font-medium">
            Worst-case cost{n > 1 ? ` for ${n} leads` : ""} (later steps only run if a lead passes)
          </div>
          <ul className="mb-2 space-y-1">
            {config.estimate.lines.map((l) => (
              <li key={l.label} className="flex justify-between gap-2 text-muted-foreground">
                <span>{l.label}</span>
                <span className="tabular-nums">${(l.cost * n).toFixed(3)}</span>
              </li>
            ))}
          </ul>
          <div className="mb-2 flex justify-between border-t border-border pt-2 font-medium">
            <span>Total</span>
            <span className="tabular-nums">${total.toFixed(3)}</span>
          </div>
          <div className="mb-2 text-muted-foreground">Budget remaining: ${config.remaining.toFixed(3)}</div>
          {ids.length > 25 && <div className="mb-2 text-muted-foreground">Runs the first 25. Click again for the rest.</div>}
          {config.blocked && <div className="mb-2 text-amber-700">{config.blocked}</div>}
          {over && <div className="mb-2 text-rose-600">Exceeds the remaining budget.</div>}
          {busy && <div className="mb-2 text-muted-foreground">Already running. Progress shows on each lead.</div>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={busy || over || Boolean(config.blocked)} onClick={run}>
              Confirm and run
            </Button>
          </div>
        </div>
  );
  if (size === "icon") {
    const running = runs.running.has(ids[0]);
    return (
      <div className="relative inline-flex">
        <Tip label={running ? "Enriching…" : label} hint="E" hide={open}>
          <button
            type="button"
            data-enrich-trigger
            onClick={() => setOpen((o) => !o)}
            disabled={!n}
            aria-label={label}
            aria-expanded={open}
            className={cn(ICON_BUTTON, open && "bg-muted text-foreground", running && "text-violet-600")}
          >
            {running ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          </button>
        </Tip>
        {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />}
        {open && confirm}
      </div>
    );
  }
  return (
    <div className="relative inline-block">
      <button
        onClick={() => setOpen((o) => !o)}
        disabled={!n && !busy}
        className={cn(
          size === "xs"
            ? "relative inline-flex items-center gap-1 overflow-hidden rounded-md border border-border bg-background px-2 py-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-40"
            : cn(control, "relative overflow-hidden"),
        )}
      >
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
        {busy ? (batch.length > 1 ? `Enriching ${batch.length - left} of ${batch.length}` : "Enriching…") : label}
        {busy && batch.length > 1 && (
          <span className="absolute inset-x-0 bottom-0 h-0.5 bg-muted">
            <span className="block h-full bg-emerald-500 transition-all" style={{ width: `${Math.max(4, ((batch.length - left) / batch.length) * 100)}%` }} />
          </span>
        )}
      </button>
      {msg && !open && batch.length > 1 && (
        <div className="absolute right-0 top-full z-10 mt-1 w-64 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">
          {friendlyError(msg)}{" "}
          <button className="underline" onClick={() => setMsg(null)}>
            Dismiss
          </button>
        </div>
      )}
      {open && <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />}
      {open && confirm}
    </div>
  );
}

export type EmailState =
  | { kind: "found" | "inbox"; email: string; score: number | null }
  | { kind: "not_found" | "no_name" | "no_domain" | "off" | "not_passed" | "error"; email: null };

/** What happened to the email, also for runs saved before email_outcome existed. */
export function emailState(e: EnrichmentView): EmailState {
  if (e.email) return { kind: e.email_kind === "inbox" ? "inbox" : "found", email: e.email, score: e.email_score };
  if (e.status === "error") return { kind: "error", email: null };
  if (e.email_outcome && e.email_outcome !== "found" && e.email_outcome !== "inbox") return { kind: e.email_outcome, email: null };
  if (e.status === "no_website") return { kind: "no_domain", email: null };
  if (e.status !== "passed") return { kind: "not_passed", email: null };
  const steps = e.steps.join(" ");
  if (/lookup is off/i.test(steps)) return { kind: "off", email: null };
  if (/No company domain/i.test(steps)) return { kind: "no_domain", email: null };
  if (/No clear first and last name/i.test(steps)) return { kind: "no_name", email: null };
  return { kind: "not_found", email: null };
}

/** One plain sentence for a missing email. */
export function noEmailText(s: EmailState, domain: string | null) {
  switch (s.kind) {
    case "not_found":
      return `No email found at ${domain ?? "their company"}`;
    case "no_name":
      return "Couldn't tell their full name to look it up";
    case "no_domain":
      return "No company website to search";
    case "off":
      return "Email lookup is off";
    case "not_passed":
      return "Not looked up: they didn't pass your rules";
    default:
      return "Not looked up";
  }
}

/** Whether "Find email" makes sense for this result. */
export function canFindEmail(s: EmailState, domain: string | null) {
  return s.kind === "not_found" || s.kind === "no_name" || (s.kind === "not_passed" && Boolean(domain));
}

/** "Find email" for one lead whose lookup missed or was skipped. */
export function FindEmailButton({ id, config, label = "Find email" }: { id: string; config?: EnrichConfig; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!config?.emailLookup) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const r = await findEmailAction(id);
            setMsg(r.ok ? (r.email ? null : "Still nothing. Nothing was charged.") : friendlyError(r.error));
            router.refresh();
          })
        }
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
        title={`Hunter: their name at the company, then anyone it knows there (them or a shared inbox). About $${(config.emailCost ?? 0.05).toFixed(2)} per lookup, only charged when it finds one.`}
      >
        {pending ? <Loader2 className="size-3 animate-spin" /> : <Search className="size-3" />}
        {pending ? "Looking…" : label}
      </button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** Their LinkedIn profile as a small link chip. */
export function LinkedInChip({ url, className }: { url: string; className?: string }) {
  const handle = decodeURIComponent(url.replace(/\/+$/, "").split("/in/")[1] ?? "LinkedIn");
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      title="Open their LinkedIn profile"
      className={cn("inline-flex h-7 max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted", className)}
    >
      <LinkedInLogo className="size-3 shrink-0 text-[#0A66C2]" />
      <span className="truncate">{handle}</span>
    </a>
  );
}

/** Whether "Find LinkedIn" makes sense: enriched, no URL yet, and not already looked up and missed. */
export function canFindLinkedIn(e: EnrichmentView) {
  return !e.linkedin_url && e.status !== "error" && e.linkedin_outcome !== "not_found";
}

/** "Find LinkedIn" for one enriched lead: People Data Labs on their X profile, name and company. */
export function FindLinkedInButton({ id, config }: { id: string; config?: EnrichConfig }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!config?.linkedinLookup) return null;
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setMsg(null);
            const r = await findLinkedInAction(id);
            setMsg(r.ok ? (r.url ? null : "No match. Nothing was charged.") : friendlyError(r.error));
            router.refresh();
          })
        }
        className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
        title={`People Data Labs: matches their X profile, name and company to a LinkedIn profile. About $${(config.linkedinCost ?? 0.28).toFixed(2)}, only charged on a match.`}
      >
        {pending ? <Loader2 className="size-3 animate-spin" /> : <LinkedInLogo className="size-3 text-[#0A66C2]" />}
        {pending ? "Looking…" : "Find LinkedIn"}
      </button>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

/** The email with Copy and Email buttons. */
export function EmailChip({ s, className }: { s: Extract<EmailState, { email: string }>; className?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className={cn("inline-flex max-w-full items-center overflow-hidden rounded-full border border-border bg-card text-xs", className)}>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(s.email);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="inline-flex h-7 min-w-0 items-center gap-1.5 px-2.5 font-medium hover:bg-muted"
        title={copied ? "Copied" : `Copy${s.score != null ? ` · Hunter confidence ${s.score}` : ""}`}
      >
        {copied ? <Check className="size-3 shrink-0 text-emerald-600" /> : <Copy className="size-3 shrink-0 text-muted-foreground" />}
        <span className="truncate">{s.email}</span>
        {s.kind === "inbox" && <span className="shrink-0 font-normal text-muted-foreground">company inbox</span>}
      </button>
      <a href={`mailto:${s.email}`} className="inline-flex h-7 shrink-0 items-center border-l border-border px-2 text-muted-foreground hover:bg-muted hover:text-foreground" title="Email them">
        <Mail className="size-3.5" />
      </a>
    </span>
  );
}

/** The scoring detail (rules matched, steps, cost), for anyone who wants to see why. Collapsed by default. */
export function EnrichmentDetails({ e }: { e: EnrichmentView }) {
  return (
    <details className="group text-xs text-muted-foreground">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 select-none hover:text-foreground [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
        Why
      </summary>
      <div className="mt-1.5 space-y-1.5 pl-4">
        {e.company_summary && <p>{e.company_summary}</p>}
        <p className="tabular-nums">
          Score {round(e.total_score)}, passes at {round(e.threshold)} · cost ${e.cost_usd.toFixed(3)}
        </p>
        {e.site_error && <p className="text-amber-800">Their site couldn&apos;t be read, so this was scored from the bio.</p>}
        {(e.rule_hits.length > 0 || e.keyword_hits.length > 0) && (
          <ul className="space-y-0.5">
            {e.rule_hits.map((h) => (
              <li key={h.when} title={h.evidence ?? undefined}>
                <span className={cn("tabular-nums", h.discard ? "text-rose-700" : h.points < 0 ? "" : "text-emerald-700")}>
                  {h.discard ? "Discard" : `${h.points > 0 ? "+" : ""}${round(h.points)}`}
                </span>{" "}
                {h.when}
              </li>
            ))}
            {e.keyword_hits.length > 0 && (
              <li>
                <span className="text-sky-700">+{round(e.post_points)}</span> posts mention {e.keyword_hits.join(", ")}
              </li>
            )}
          </ul>
        )}
        <ol className="list-decimal space-y-0.5 pl-4">
          {e.steps.map((st, i) => (
            <li key={i}>{st}</li>
          ))}
        </ol>
      </div>
    </details>
  );
}

/**
 * The enrichment result on a lead card, kept to what you act on: their company and the email.
 * The scoring detail sits behind "Why".
 */
export function EnrichmentResult({ id, e, config }: { id: string; e: EnrichmentView; config?: EnrichConfig }) {
  // A failed run is a quiet note, not a card: nothing was charged and the button beside it retries.
  if (e.status === "error")
    return <p className="mt-2 text-xs text-muted-foreground">Not enriched yet. {friendlyError(e.error ?? "")} Nothing was charged; use Retry enrich to try again.</p>;
  const s = emailState(e);
  const fit = e.status === "passed";
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
      <span className={cn("inline-flex min-w-0 items-center gap-1.5", !fit && "text-muted-foreground")}>
        <Building2 className="size-3.5 shrink-0 text-muted-foreground" />
        {e.company_name && <span className="font-medium">{e.company_name}</span>}
        {e.domain && (
          <span className="text-muted-foreground">
            {e.company_name ? "· " : ""}
            {e.domain}
          </span>
        )}
        {!e.company_name && !e.domain && <span>No website</span>}
        {!fit && e.status !== "no_website" && <span className="text-muted-foreground">· {e.status === "discarded" ? "ruled out by your rules" : "below your pass score"}</span>}
      </span>
      {s.email ? (
        <EmailChip s={s} />
      ) : (
        <span className="inline-flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <MailX className="size-3.5" />
            {noEmailText(s, e.domain)}
          </span>
          {canFindEmail(s, e.domain) && <FindEmailButton id={id} config={config} label={s.kind === "not_found" ? "Try company inbox" : "Find email"} />}
        </span>
      )}
      {e.linkedin_url ? <LinkedInChip url={e.linkedin_url} /> : fit && canFindLinkedIn(e) && <FindLinkedInButton id={id} config={config} />}
      <EnrichmentDetails e={e} />
    </div>
  );
}

const round = (n: number) => Math.round(n * 10) / 10;

const STEPS: { key: Exclude<Step, "queued" | "done">; label: string }[] = [
  { key: "crawl", label: "Reading website" },
  { key: "rules", label: "Checking your rules" },
  { key: "posts", label: "Reading recent posts" },
  { key: "email", label: "Finding email" },
  { key: "linkedin", label: "Finding LinkedIn" },
];

/** Live progress (or a failed run) on a lead card. Renders nothing when idle. */
export function EnrichProgress({ id }: { id: string }) {
  const runs = useEnrichRuns();
  const err = runs.errors[id];
  if (err && !runs.running.has(id)) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <TriangleAlert className="size-3.5" />
        {friendlyError(err)}
        <details className="basis-full text-amber-800/80">
          <summary className="cursor-pointer select-none">Details</summary>
          <p className="mt-1 break-words">{err}</p>
        </details>
        <button className="ml-auto underline" onClick={() => enrichRuns.dismiss(id)}>
          Dismiss
        </button>
      </div>
    );
  }
  if (!runs.running.has(id)) return null;
  const step = runs.steps[id] ?? "queued";
  const at = STEPS.findIndex((s) => s.key === step);
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs">
      {step === "queued" && (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" /> Waiting to start
        </span>
      )}
      {STEPS.map((s, i) => {
        const state = step === "done" || (at >= 0 && i < at) ? "done" : i === at ? "active" : "todo";
        return (
          <span
            key={s.key}
            className={cn(
              "inline-flex items-center gap-1.5",
              state === "done" && "text-emerald-700",
              state === "active" && "font-medium text-foreground",
              state === "todo" && "text-muted-foreground/60",
            )}
          >
            {state === "done" ? <Check className="size-3.5" /> : state === "active" ? <Loader2 className="size-3.5 animate-spin" /> : <CircleDashed className="size-3.5" />}
            {s.label}
          </span>
        );
      })}
    </div>
  );
}
