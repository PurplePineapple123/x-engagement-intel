"use client";

import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Check, Globe, Loader2, RefreshCw, Sparkles, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { control } from "@/components/ui/control";
import { Tweet, type TweetAuthor } from "@/components/tweet";
import { finishOnboardingAction, onboardingDraftAction, onboardingSaveAction, onboardingSyncAction, trackSuggestionsAction } from "@/app/actions";
import { CompetitorPicker } from "@/components/competitor-picker";
import type { CompetitorSuggestion } from "@/lib/competitor-ai";
import type { IcpFields, IcpKey } from "@/lib/icp-fields";
import type { FirstPost } from "@/lib/onboarding";

type Step = "site" | "drafting" | "review" | "competitors" | "posts" | "pick";
type Comp = { status: "idle" | "loading" | "done" | "error"; suggestions: CompetitorSuggestion[]; costUsd: number | null; error?: string };
interface Suggestions {
  posts: FirstPost[];
  total: number;
  remaining: number;
}

const usd = (n: number) => `$${n < 0.1 && n > 0 ? n.toFixed(3) : n.toFixed(2)}`;
const hostOf = (url: string) => url.replace(/^https?:\/\//i, "").replace(/^www\./, "").replace(/\/.*$/, "");

/** The fields shown on the review step; the rest (partners, enrichment rules, keywords) are saved as drafted. */
const SHOWN: { key: IcpKey; label: string; hint?: string; rows: number; half?: boolean }[] = [
  { key: "product_description", label: "What you sell", rows: 2 },
  { key: "icp", label: "Your ideal customer", hint: "Who's a fit, and what counts as evidence", rows: 4 },
  { key: "industries", label: "Industries", hint: "One per line", rows: 5, half: true },
  { key: "buyer_roles", label: "Buyer roles", hint: "One per line", rows: 5, half: true },
  { key: "exclusions", label: "Never a fit", hint: "Consumers, job seekers, anyone to skip", rows: 2 },
];

function Mark() {
  return (
    <div className="flex items-center gap-2">
      <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background">
        <Sparkles className="size-4" />
      </div>
      <span className="text-[15px] font-semibold tracking-tight">Engagement Intel</span>
    </div>
  );
}

function Progress({ at }: { at: number }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      <div className="flex flex-1 gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`h-1 flex-1 rounded-full ${i <= at ? "bg-foreground" : "bg-border"}`} />
        ))}
      </div>
      <span className="text-xs tabular-nums text-muted-foreground">Step {at + 1} of 4</span>
    </div>
  );
}

function Note({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "error" }) {
  return <p className={`text-[13px] leading-relaxed ${tone === "error" ? "text-rose-600" : "text-muted-foreground"}`}>{children}</p>;
}

export function Onboarding(props: {
  user: { name: string | null; username: string; avatarUrl: string | null };
  initial: { name: string; website: string; websiteFromX: boolean; fields: IcpFields };
  aiOn: boolean;
  live: boolean;
  draftUsd: number;
  syncUsd: number;
  syncCount: number;
  remaining: number;
  /** Set when they already have posts: the posts step goes straight to the suggestion. */
  existing: Suggestions | null;
  /** Worst case for finding competitors (Claude with web search, plus X lookups), or null when AI is off. */
  compUsd: number | null;
  /** One manual X lookup. */
  lookupUsd: number;
  /** Suggestions from an earlier run (?again=1). */
  suggestions: CompetitorSuggestion[];
}) {
  const [step, setStep] = useState<Step>("site");
  const [name, setName] = useState(props.initial.name);
  const [website, setWebsite] = useState(props.initial.website);
  const [fields, setFields] = useState<IcpFields>(props.initial.fields);
  const [summary, setSummary] = useState<string | null>(null);
  const [draftCost, setDraftCost] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [found, setFound] = useState<Suggestions | null>(props.existing);
  const [pick, setPick] = useState<string | null>(props.existing?.posts.find((p) => p.fits)?.id ?? null);
  const [pending, start] = useTransition();
  const [comp, setComp] = useState<Comp>({ status: props.suggestions.length ? "done" : "idle", suggestions: props.suggestions, costUsd: null });
  const [chosen2, setChosen2] = useState<Set<number>>(new Set(props.suggestions.filter((s) => !s.tracked).map((s) => s.id)));
  const [trackMsg, setTrackMsg] = useState<string | null>(null);
  const first = props.user.name?.split(" ")[0] ?? `@${props.user.username}`;

  // Reading a site takes a few seconds; switch the label so it doesn't look stuck.
  useEffect(() => {
    if (step !== "drafting") return;
    const t = setTimeout(() => setSlow(true), 3500);
    return () => clearTimeout(t);
  }, [step]);

  const leave = (to: string) =>
    start(async () => {
      await finishOnboardingAction();
      // A full load: this page renders without the app shell, and a client navigation would keep it that way.
      window.location.assign(to);
    });

  // Runs alongside the ICP draft (a route, so it doesn't wait for the draft), ready by the competitors step.
  const [searched, setSearched] = useState<string | null>(null);
  const findCompetitors = (n = name, w = website) => {
    if (props.compUsd == null) return;
    setSearched(`${n}|${w}`);
    setComp((c) => ({ ...c, status: "loading", error: undefined }));
    fetch("/api/onboarding/competitors", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: n, website: w }) })
      .then((r) => r.json())
      .then((r: { ok: true; suggestions: CompetitorSuggestion[]; costUsd: number } | { ok: false; error: string }) => {
        if (!r.ok) return setComp((c) => ({ ...c, status: "error", error: r.error }));
        setComp({ status: "done", suggestions: r.suggestions, costUsd: r.costUsd });
        setChosen2(new Set(r.suggestions.filter((s) => !s.tracked).map((s) => s.id)));
      })
      .catch(() => setComp((c) => ({ ...c, status: "error", error: "Couldn't reach the server." })));
  };

  const track = () => {
    setErr(null);
    start(async () => {
      if (chosen2.size) {
        const r = await trackSuggestionsAction([...chosen2].map((id) => ({ id })));
        if (!r.ok) return setErr(r.error);
        setTrackMsg(r.message ?? null);
      }
      setStep(found ? "pick" : "posts");
    });
  };

  const draft = () => {
    setErr(null);
    // Going back and drafting again only searches again if the company changed.
    if (website.trim() && props.compUsd != null && comp.status !== "loading" && searched !== `${name}|${website}`) findCompetitors(name, website);
    if (!website.trim()) return setErr("Add your company website, or fill the profile in yourself.");
    setSlow(false);
    setStep("drafting");
    start(async () => {
      const r = await onboardingDraftAction(name, website);
      if (!r.ok) {
        setErr(r.error);
        setStep("site");
        return;
      }
      setFields(r.fields);
      setSummary(r.summary);
      setDraftCost(props.aiOn ? r.costUsd : null);
      if (!name.trim()) setName(hostOf(website).split(".")[0].replace(/^./, (c) => c.toUpperCase()));
      setStep("review");
    });
  };

  const save = () => {
    setErr(null);
    start(async () => {
      const r = await onboardingSaveAction(name, website, fields);
      if (!r.ok) return setErr(r.error);
      setStep("competitors");
    });
  };

  const sync = () => {
    setErr(null);
    start(async () => {
      const r = await onboardingSyncAction();
      if (!r.ok) return setErr(r.error);
      setFound(r);
      setPick(r.posts.find((p) => p.fits)?.id ?? null);
      setStep("pick");
    });
  };

  const at = step === "site" || step === "drafting" ? 0 : step === "review" ? 1 : step === "competitors" ? 2 : 3;
  const openComp = comp.suggestions.filter((s) => !s.tracked);
  const author: TweetAuthor = { name: props.user.name, username: props.user.username, avatarUrl: props.user.avatarUrl };
  const chosen = found?.posts.find((p) => p.id === pick) ?? null;

  return (
    <div className="flex min-h-screen flex-col bg-muted/40">
      <header className="flex items-center justify-between px-6 py-5 sm:px-10">
        <Mark />
        <button type="button" onClick={() => leave("/")} disabled={pending} className="text-[13px] font-medium text-muted-foreground hover:text-foreground disabled:opacity-50">
          Skip setup
        </button>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pb-16 sm:pt-6">
        <div className="w-full max-w-[560px] rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
          <Progress at={at} />

          {step === "site" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (props.aiOn) draft();
                else {
                  setErr(null);
                  setStep("review");
                }
              }}
            >
              <h1 className="text-[22px] font-semibold tracking-tight">Welcome, {first}. What&apos;s your company&apos;s website?</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {props.aiOn
                  ? "We'll read it and draft who your ideal customers are, so everyone who engages with your posts gets scored against the right profile."
                  : "Leads are scored against your ideal customer. Add your site, then describe who you sell to."}
              </p>

              <label className="mt-6 block text-[13px] font-medium" htmlFor="ob-website">
                Website
              </label>
              <div className="relative mt-1.5">
                <Globe className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="ob-website"
                  autoFocus
                  inputMode="url"
                  placeholder="yourcompany.com"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  className="h-10 pl-9 text-[15px]"
                />
              </div>
              {props.initial.websiteFromX && website === props.initial.website && <p className="mt-1.5 text-xs text-muted-foreground">From your X profile.</p>}

              <label className="mt-4 block text-[13px] font-medium" htmlFor="ob-name">
                Company name
              </label>
              <Input id="ob-name" placeholder="Acme" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5 h-10 text-[15px]" />

              {err && (
                <div className="mt-4">
                  <Note tone="error">{err}</Note>
                </div>
              )}

              <Button type="submit" className="mt-6 h-10 w-full rounded-full text-sm" disabled={pending}>
                {props.aiOn ? (
                  <>
                    <Sparkles /> Draft my ideal customer
                  </>
                ) : (
                  "Continue"
                )}
              </Button>
              <div className="mt-3 flex items-center justify-between gap-3">
                {props.aiOn ? (
                  <Note>
                    Reads your homepage, drafts it with Claude and looks for your competitors.{" "}
                    {props.live ? `Up to ${usd(props.draftUsd + (props.compUsd ?? 0))} of your ${usd(props.remaining)} budget.` : "Sample mode: not billed."}
                  </Note>
                ) : (
                  <span />
                )}
                {props.aiOn && (
                  <button
                    type="button"
                    onClick={() => {
                      setErr(null);
                      setStep("review");
                    }}
                    className="shrink-0 text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                  >
                    Fill it in myself
                  </button>
                )}
              </div>
            </form>
          )}

          {step === "drafting" && (
            <div className="flex flex-col items-center py-14 text-center">
              <Loader2 className="size-6 animate-spin text-muted-foreground" />
              <p className="mt-4 text-[15px] font-medium">{slow ? "Drafting your ideal customer…" : `Reading ${hostOf(website)}…`}</p>
              <p className="mt-1 text-[13px] text-muted-foreground">This takes about 15 seconds.</p>
            </div>
          )}

          {step === "review" && (
            <div>
              <div className="flex items-start justify-between gap-3">
                <h1 className="text-[22px] font-semibold tracking-tight">Here&apos;s who we&apos;ll look for</h1>
                {draftCost != null && (
                  <span className="mt-1.5 shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground" title="What the draft cost">
                    Drafted · {usd(draftCost)}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {summary
                  ? "Drafted from your website. Fix anything that's off; you can refine it later in Business & ICP."
                  : "Describe who you sell to. You can refine it later in Business & ICP, or let the AI learn from your reviews."}
              </p>

              <div className="mt-5 grid grid-cols-2 gap-x-3 gap-y-4">
                <div className="col-span-2">
                  <label className="block text-[13px] font-medium" htmlFor="ob-name2">
                    Company name
                  </label>
                  <Input id="ob-name2" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" />
                </div>
                {SHOWN.map((f) => (
                  <div key={f.key} className={f.half ? "col-span-2 sm:col-span-1" : "col-span-2"}>
                    <label className="flex items-baseline justify-between gap-2 text-[13px] font-medium" htmlFor={`ob-${f.key}`}>
                      {f.label}
                      {f.hint && <span className="truncate text-[11px] font-normal text-muted-foreground">{f.hint}</span>}
                    </label>
                    <Textarea
                      id={`ob-${f.key}`}
                      rows={f.rows}
                      value={fields[f.key]}
                      onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })}
                      className="mt-1.5 text-[13px] leading-relaxed"
                    />
                  </div>
                ))}
              </div>

              {err && (
                <div className="mt-4">
                  <Note tone="error">{err}</Note>
                </div>
              )}

              <div className="mt-6 flex items-center justify-between gap-3">
                <button type="button" className={control} onClick={() => setStep("site")} disabled={pending}>
                  <ArrowLeft /> Back
                </button>
                <Button className="h-10 rounded-full px-5" onClick={save} disabled={pending}>
                  {pending ? <Loader2 className="animate-spin" /> : <Check />}
                  Save and continue
                </Button>
              </div>
            </div>
          )}

          {step === "competitors" && (
            <div>
              <div className="flex items-start justify-between gap-3">
                <h1 className="text-[22px] font-semibold tracking-tight">Competitors to watch</h1>
                {comp.costUsd != null && comp.status === "done" && props.live && (
                  <span className="mt-1.5 shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums text-muted-foreground" title="What finding them cost">
                    Found · {usd(comp.costUsd)}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                People who like, reply to and repost your competitors&apos; posts are often shopping for what you sell. Track their accounts and you can scan
                those posts for leads. Anyone who works at them is never counted as a lead.
              </p>

              <div className="mt-5">
                {comp.status === "loading" ? (
                  <div className="flex items-center gap-3 rounded-xl border border-border px-4 py-5">
                    <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    <div>
                      <p className="text-[13px] font-medium">Finding your competitors…</p>
                      <p className="text-[12px] text-muted-foreground">Searching the web, then checking each account on X. Usually under a minute.</p>
                    </div>
                  </div>
                ) : comp.status === "error" ? (
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
                    <Note>{comp.error}</Note>
                    <button type="button" className={control} onClick={() => findCompetitors()}>
                      <RefreshCw /> Retry
                    </button>
                  </div>
                ) : comp.status === "idle" && props.compUsd != null ? (
                  <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-dashed border-border px-4 py-3">
                    <Note>Let Claude find them from your website and X profile. {props.live ? `Up to ${usd(props.compUsd)}.` : "Sample mode: not billed."}</Note>
                    <button type="button" className={control} onClick={() => findCompetitors()} disabled={!website.trim() && !name.trim()}>
                      <Swords /> Find competitors
                    </button>
                  </div>
                ) : comp.status === "done" && openComp.length === 0 ? (
                  <div className="mb-3">
                    <Note>No competitor accounts found on X. Add any you know below.</Note>
                  </div>
                ) : null}
                {comp.status !== "loading" && (
                  <CompetitorPicker
                    live={props.live}
                    suggestions={comp.suggestions}
                    onChange={(next) => setComp((c) => ({ ...c, status: "done", suggestions: next }))}
                    selected={chosen2}
                    onSelect={setChosen2}
                    addNote={props.live ? `Looks the account up on X: ${usd(props.lookupUsd)}.` : "Sample mode: not billed."}
                  />
                )}
              </div>

              {err && (
                <div className="mt-4">
                  <Note tone="error">{err}</Note>
                </div>
              )}

              <div className="mt-6 flex items-center justify-between gap-3">
                <button type="button" className={control} onClick={() => setStep("review")} disabled={pending}>
                  <ArrowLeft /> Back
                </button>
                <div className="flex items-center gap-3">
                  <button type="button" onClick={() => setStep(found ? "pick" : "posts")} disabled={pending} className="text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                    Skip
                  </button>
                  <Button className="h-10 rounded-full px-5" onClick={track} disabled={pending || comp.status === "loading" || chosen2.size === 0}>
                    {pending ? <Loader2 className="animate-spin" /> : <Check />}
                    {chosen2.size ? `Track ${chosen2.size} account${chosen2.size === 1 ? "" : "s"}` : "Track"}
                  </Button>
                </div>
              </div>
              <p className="mt-3 text-right text-[12px] text-muted-foreground">Tracking is free. Posts load only when you ask, cost shown first.</p>
            </div>
          )}

          {step === "posts" && (
            <div>
              <h1 className="text-[22px] font-semibold tracking-tight">Pull in your recent posts</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                We&apos;ll read your latest {props.syncCount} posts on X and suggest the best one to scan first. Read-only: we never post for you.
              </p>
              {trackMsg && <p className="mt-3 flex items-center gap-1.5 text-[13px] text-emerald-700"><Check className="size-3.5" /> {trackMsg}</p>}
              {err && (
                <div className="mt-4">
                  <Note tone="error">{err}</Note>
                </div>
              )}
              <Button className="mt-6 h-10 w-full rounded-full text-sm" onClick={sync} disabled={pending}>
                {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                {pending ? "Reading your posts…" : "Sync my posts"}
              </Button>
              <div className="mt-3 flex items-center justify-between gap-3">
                <Note>{props.live ? `Up to ${usd(props.syncUsd)}, images included.` : "Sample mode: not billed."}</Note>
                <button type="button" onClick={() => leave("/")} disabled={pending} className="shrink-0 text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Skip for now
                </button>
              </div>
            </div>
          )}

          {step === "pick" && found && (
            <div>
              {found.posts.length === 0 ? (
                <>
                  <h1 className="text-[22px] font-semibold tracking-tight">{found.total ? "No engagement to scan yet" : "No posts yet"}</h1>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {found.total
                      ? `We synced ${found.total} post${found.total === 1 ? "" : "s"}, but none has likes, replies or reposts yet. Once one does, open it from Your posts and scan it.`
                      : "We didn't find any posts on your X account. Once you post, sync from Your posts, or use Check a post to paste any post link."}
                  </p>
                  <Button className="mt-6 h-10 w-full rounded-full text-sm" onClick={() => leave("/")} disabled={pending}>
                    Go to your posts
                  </Button>
                </>
              ) : (
                <>
                  <h1 className="text-[22px] font-semibold tracking-tight">Start with this post</h1>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    Scanning finds everyone who liked, replied, reposted or quoted it, then scores each person against your ideal customer.
                  </p>

                  <div className="mt-5 space-y-2" role="radiogroup" aria-label="Post to scan first">
                    {found.posts.map((p) => {
                      const on = p.id === pick;
                      return (
                        <div
                          key={p.id}
                          role="radio"
                          aria-checked={on}
                          aria-disabled={!p.fits}
                          tabIndex={p.fits ? 0 : -1}
                          onClick={() => p.fits && setPick(p.id)}
                          onKeyDown={(e) => {
                            if (p.fits && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              setPick(p.id);
                            }
                          }}
                          className={`block w-full cursor-pointer rounded-xl border px-4 py-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            on ? "border-foreground ring-1 ring-foreground" : "border-border hover:bg-muted/40"
                          } ${p.fits ? "" : "cursor-not-allowed opacity-60"}`}
                        >
                          <Tweet
                            author={author}
                            text={p.text}
                            createdAt={p.createdAt}
                            clamp={!on}
                            footer={
                              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground">
                                <span className="tabular-nums">{p.likes.toLocaleString()} likes</span>
                                <span className="tabular-nums">{p.replies.toLocaleString()} replies</span>
                                <span className="tabular-nums">{p.reposts.toLocaleString()} reposts</span>
                                <span className="ml-auto tabular-nums font-medium text-foreground">
                                  {p.fits ? `Scan up to ${usd(p.scanUsd)}` : `${usd(p.scanUsd)}: over your budget`}
                                </span>
                              </div>
                            }
                          />
                        </div>
                      );
                    })}
                  </div>

                  {err && (
                    <div className="mt-4">
                      <Note tone="error">{err}</Note>
                    </div>
                  )}

                  <Button
                    className="mt-6 h-10 w-full rounded-full text-sm"
                    disabled={pending || !chosen}
                    onClick={() => chosen && leave(`/posts/${encodeURIComponent(chosen.id)}?scan=1`)}
                  >
                    {pending && <Loader2 className="animate-spin" />}
                    Scan this post
                  </Button>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <Note>
                      {chosen
                        ? `You'll confirm the cost on the next screen. ${props.live ? `Budget left: ${usd(found.remaining)}.` : ""}`
                        : "None of these fits your remaining budget. Ask the admin to raise it."}
                    </Note>
                    <button type="button" onClick={() => leave("/")} disabled={pending} className="shrink-0 text-[13px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                      See all posts
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
