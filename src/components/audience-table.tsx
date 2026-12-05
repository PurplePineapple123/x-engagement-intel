"use client";

import { useEffect, useMemo, useOptimistic, useState, useTransition } from "react";
import { ExternalLink, Lock, MessageSquare, Briefcase } from "lucide-react";
import { Avatar } from "./avatar";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { cn, compact } from "@/lib/utils";
import type { OtherFit } from "@/lib/data";
import { outcomeAction, setReviewAction, userVerdictAction } from "@/app/actions";

export interface AudienceItem {
  enrichment?: string | null;
  /** Competitor handles (comma list) whose posts they engaged with. */
  via?: string | null;
  /** When a follower check first saw them follow you (null: not a follower). */
  followed_at?: string | null;
  /** 1 when they already followed before tracking started. */
  follow_baseline?: number | null;
  /** Engagement trail across all of your posts. */
  trail_posts?: number;
  trail_replies?: number;
  trail_quotes?: number;
  trail_likes?: number;
  trail_reposts?: number;
  first_seen?: string | null;
  last_seen?: string | null;
  /** When the app first / last found an engagement from them (drives the New view). */
  found_at?: string | null;
  last_found_at?: string | null;
  /** When you last opened this lead; clears New for anything found before it. */
  viewed_at?: string | null;
  /** Set when you removed this lead; reengaged when they replied or quoted again since. */
  removed_at?: string | null;
  reengaged?: number;
  writes?: { type: string; text: string; id: string | null; post: string }[] | null;
  /** How each of your other businesses rates them. */
  other_fits?: OtherFit[] | null;
  account_id: string;
  username: string;
  name: string | null;
  bio: string | null;
  website: string | null;
  avatar_url: string | null;
  followers: number | null;
  verified: number;
  protected: number;
  source: "live" | "synthetic";
  types: string;
  post_ids: string;
  classification: string | null;
  status: string | null;
  notes: string | null;
  conversations: number;
  opportunities: number;
  stale: number;
  ai_verdict: string | null;
  ai_score: number | null;
  ai_role: string | null;
  ai_company: string | null;
  ai_reason: string | null;
  user_verdict: string | null;
  wrote: string | null;
}

const VERDICTS = [
  { value: "qualified", label: "Qualified", variant: "success" as const },
  { value: "maybe", label: "Maybe", variant: "warning" as const },
  { value: "not", label: "Not", variant: "outline" as const },
];
const verdictOf = (r: AudienceItem) => r.user_verdict ?? r.ai_verdict;

const CLASSES = [
  { value: "potential_customer", label: "Potential customer", short: "Customer", key: "1", variant: "success" as const },
  { value: "potential_partner", label: "Potential partner", short: "Partner", key: "2", variant: "info" as const },
  { value: "relevant_relationship", label: "Relevant business relationship", short: "Relationship", key: "3", variant: "violet" as const },
  { value: "not_relevant", label: "Not relevant", short: "Not relevant", key: "4", variant: "outline" as const },
  { value: "insufficient_info", label: "Insufficient information", short: "Insufficient", key: "5", variant: "warning" as const },
];

const TYPE_LABEL: Record<string, string> = { like: "Like", repost: "Repost", reply: "Reply", quote: "Quote" };

type Patch = { id: string; classification?: string | null; status?: string; conv?: number; opp?: number; verdict?: string | null };

export function AudienceTable({ items, postLabels, showSource }: { items: AudienceItem[]; postLabels: Record<string, string>; showSource: boolean }) {
  const [, start] = useTransition();
  const [rows, apply] = useOptimistic(items, (state: AudienceItem[], p: Patch) =>
    state.map((r) =>
      r.account_id === p.id
        ? {
            ...r,
            classification: p.classification !== undefined ? p.classification : r.classification,
            status: p.status ?? (p.classification ? (r.status === "follow_up" ? "follow_up" : "reviewed") : r.status),
            user_verdict: p.verdict !== undefined ? p.verdict : r.user_verdict,
            conversations: r.conversations + (p.conv ?? 0),
            opportunities: r.opportunities + (p.opp ?? 0),
          }
        : r,
    ),
  );
  const [q, setQ] = useState("");
  const scored = items.some((r) => r.ai_verdict);
  const [cls, setCls] = useState(scored ? "" : "unreviewed");
  const [verdict, setVerdict] = useState(scored ? "qualified" : "");
  const [type, setType] = useState("");
  const [rawCursor, setCursor] = useState(0);

  const visible = useMemo(() => {
    const needle = q.toLowerCase();
    return rows.filter((r) => {
      if (needle && !`${r.username} ${r.name ?? ""} ${r.bio ?? ""} ${r.website ?? ""}`.toLowerCase().includes(needle)) return false;
      if (type && !r.types.split(",").includes(type)) return false;
      if (verdict && verdictOf(r) !== verdict) return false;
      if (cls === "unreviewed") return !r.classification;
      if (cls === "relevant") return ["potential_customer", "potential_partner", "relevant_relationship"].includes(r.classification ?? "");
      if (cls === "follow_up") return r.status === "follow_up";
      if (cls) return r.classification === cls;
      return true;
    });
  }, [rows, q, cls, type, verdict]);
  const cursor = Math.max(0, Math.min(rawCursor, visible.length - 1));

  const classify = (id: string, value: string | null) =>
    start(async () => {
      apply({ id, classification: value });
      await setReviewAction(id, { classification: value });
    });
  const correct = (r: AudienceItem, value: string) =>
    start(async () => {
      // Picking the AI's own verdict clears any correction; anything else records one.
      const v = value === r.ai_verdict ? null : value;
      apply({ id: r.account_id, verdict: v });
      await userVerdictAction(r.account_id, v as "qualified" | "maybe" | "not" | null);
    });
  const followUp = (r: AudienceItem) =>
    start(async () => {
      const status = r.status === "follow_up" ? "reviewed" : "follow_up";
      apply({ id: r.account_id, status });
      await setReviewAction(r.account_id, { status });
    });
  const outcome = (id: string, kind: "conversation" | "opportunity", delta: 1 | -1) =>
    start(async () => {
      apply({ id, [kind === "conversation" ? "conv" : "opp"]: delta });
      await outcomeAction(id, kind, delta);
    });

  // Keyboard: j/k move, 1–5 classify, o open profile, f follow-up.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select")) return;
      const r = visible[cursor];
      if (e.key === "j") setCursor(Math.min(cursor + 1, visible.length - 1));
      else if (e.key === "k") setCursor(Math.max(cursor - 1, 0));
      else if (r && e.key === "o" && r.source === "live") window.open(profileUrl(r), "_blank", "noopener");
      else if (r && e.key === "f") followUp(r);
      else if (r) {
        const c = CLASSES.find((x) => x.key === e.key);
        if (c) classify(r.account_id, c.value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });


  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows.length, unreviewed: 0, relevant: 0, qualified: 0, maybe: 0, not: 0 };
    for (const r of rows) {
      const v = verdictOf(r);
      if (v) c[v]++;
      if (!r.classification) c.unreviewed++;
      if (["potential_customer", "potential_partner", "relevant_relationship"].includes(r.classification ?? "")) c.relevant++;
    }
    return c;
  }, [rows]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 pb-3">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, handle, bio, website" className="h-8 w-64 text-xs" />
        {scored && (
          <Select value={verdict} onChange={(e) => setVerdict(e.target.value)}>
            <option value="">Any AI verdict</option>
            {VERDICTS.map((v) => (
              <option key={v.value} value={v.value}>
                {v.label} ({counts[v.value]})
              </option>
            ))}
          </Select>
        )}
        <Select value={cls} onChange={(e) => setCls(e.target.value)}>
          <option value="unreviewed">Unreviewed ({counts.unreviewed})</option>
          <option value="">All ({counts.all})</option>
          <option value="relevant">All relevant ({counts.relevant})</option>
          <option value="follow_up">Follow-up</option>
          {CLASSES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </Select>
        <Select value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">Any engagement</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <span className="ml-auto text-[11px] text-muted-foreground">
          Keys: <kbd>j</kbd>/<kbd>k</kbd> move · <kbd>f</kbd> follow-up · <kbd>o</kbd> open on X
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Account</th>
              <th className="px-3 py-2 font-medium">AI verdict</th>
              <th className="px-3 py-2 font-medium">Public bio</th>
              <th className="px-3 py-2 text-right font-medium">Followers</th>
              <th className="px-3 py-2 font-medium">Engagement</th>
              {!scored && <th className="px-3 py-2 font-medium">Classification</th>}
              <th className="px-3 py-2 font-medium">Outcomes</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {visible.map((r, i) => (
              <tr
                key={r.account_id}
                onClick={() => setCursor(i)}
                className={cn("border-b border-border align-top last:border-0", i === cursor && "bg-accent/60")}
              >
                <td className="w-56 px-3 py-2">
                  <div className="flex items-start gap-2">
                    <Avatar src={r.avatar_url} name={r.username} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 truncate font-medium">
                        {r.name ?? <span className="text-muted-foreground">—</span>}
                        {r.verified ? <Badge variant="info">✓</Badge> : null}
                        {r.protected ? <Lock className="size-3 text-muted-foreground" /> : null}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">@{r.username}</div>
                      {showSource && r.source === "synthetic" && <Badge variant="warning">synthetic</Badge>}
                      {r.stale ? <Badge variant="danger">stale: refresh</Badge> : null}
                    </div>
                  </div>
                </td>
                <td className="w-72 px-3 py-2 text-xs">
                  {r.ai_verdict ? (
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1">
                        {VERDICTS.map((v) => {
                          const on = verdictOf(r) === v.value;
                          return (
                            <button
                              key={v.value}
                              onClick={(e) => (e.stopPropagation(), correct(r, v.value))}
                              title={v.value === r.ai_verdict ? "AI's verdict" : `Correct to ${v.label}`}
                              className={cn(
                                "rounded-md border px-1.5 py-0.5 text-[11px]",
                                on ? "border-transparent bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {v.label}
                            </button>
                          );
                        })}
                        <span className="ml-1 tabular-nums text-muted-foreground">{r.ai_score}</span>
                        {r.user_verdict && <Badge variant="violet">corrected</Badge>}
                      </div>
                      {(r.ai_role || r.ai_company) && (
                        <div className="font-medium">{[r.ai_role, r.ai_company].filter(Boolean).join(" · ")}</div>
                      )}
                      <p className="text-muted-foreground">{r.ai_reason}</p>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">{r.protected ? "Protected: not scored" : "Not scored yet"}</span>
                  )}
                </td>
                <td className="max-w-md px-3 py-2 text-xs">
                  {r.wrote && (
                    <p className="mb-1 line-clamp-2 rounded bg-muted/60 px-1.5 py-1 italic" title={r.wrote}>
                      “{r.wrote.split("\n---\n")[0]}”
                    </p>
                  )}
                  {r.protected ? (
                    <span className="text-muted-foreground">Protected account: profile content not stored.</span>
                  ) : (
                    <>
                      <p className="line-clamp-3 whitespace-pre-line">{r.bio ?? <span className="text-muted-foreground">No bio</span>}</p>
                      {r.website && (
                        <a href={r.website} target="_blank" rel="noreferrer nofollow" className="mt-1 inline-block text-muted-foreground hover:text-foreground">
                          {r.website.replace(/^https?:\/\//, "")} ↗
                        </a>
                      )}
                    </>
                  )}
                </td>
                <td className="px-3 py-2 text-right text-xs tabular-nums">{compact(r.followers)}</td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1">
                    {r.types.split(",").map((t) => (
                      <Badge key={t} variant="secondary">
                        {TYPE_LABEL[t] ?? t}
                      </Badge>
                    ))}
                  </div>
                  <div className="mt-1 max-w-40 truncate text-[11px] text-muted-foreground" title={r.post_ids.split(",").map((p) => postLabels[p] ?? p).join("\n")}>
                    {r.post_ids.split(",").map((p) => postLabels[p] ?? p).join(" · ")}
                  </div>
                </td>
                {!scored && (
                <td className="px-3 py-2">
                  <div className="flex max-w-64 flex-wrap gap-1">
                    {CLASSES.map((c) => {
                      const on = r.classification === c.value;
                      return (
                        <button
                          key={c.value}
                          title={`${c.label} (${c.key})`}
                          onClick={(e) => {
                            e.stopPropagation();
                            classify(r.account_id, on ? null : c.value);
                          }}
                          className={cn(
                            "rounded-md border px-1.5 py-0.5 text-[11px] transition-colors",
                            on ? "border-transparent bg-foreground text-background" : "border-border text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {c.short}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      followUp(r);
                    }}
                    className={cn("mt-1 text-[11px]", r.status === "follow_up" ? "font-medium text-amber-600" : "text-muted-foreground hover:text-foreground")}
                  >
                    {r.status === "follow_up" ? "★ Follow-up" : "☆ Follow-up"}
                  </button>
                </td>
                )}
                <td className="px-3 py-2 text-xs">
                  <OutcomeCounter icon={<MessageSquare className="size-3" />} label="Conversations" n={r.conversations} onChange={(d) => outcome(r.account_id, "conversation", d)} />
                  <OutcomeCounter icon={<Briefcase className="size-3" />} label="Opportunities" n={r.opportunities} onChange={(d) => outcome(r.account_id, "opportunity", d)} />
                </td>
                <td className="px-3 py-2 text-right">
                  {r.source === "live" ? (
                    <a href={profileUrl(r)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="outline">
                        Open on X <ExternalLink />
                      </Button>
                    </a>
                  ) : (
                    <Button size="sm" variant="outline" disabled title="Synthetic account: no real profile">
                      Open on X <ExternalLink />
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr>
                <td colSpan={scored ? 7 : 8} className="py-10 text-center text-xs text-muted-foreground">
                  Nothing matches. {cls === "unreviewed" && rows.length > 0 ? "Everything here has been reviewed." : ""}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function profileUrl(r: AudienceItem) {
  return `https://x.com/${r.username}`;
}

function OutcomeCounter({ icon, label, n, onChange }: { icon: React.ReactNode; label: string; n: number; onChange: (d: 1 | -1) => void }) {
  return (
    <div className="flex items-center gap-1 text-muted-foreground" title={label}>
      {icon}
      <button className="px-1 hover:text-foreground" onClick={(e) => (e.stopPropagation(), n > 0 && onChange(-1))} aria-label={`Remove ${label}`}>
        −
      </button>
      <span className="w-3 text-center tabular-nums text-foreground">{n}</span>
      <button className="px-1 hover:text-foreground" onClick={(e) => (e.stopPropagation(), onChange(1))} aria-label={`Add ${label}`}>
        +
      </button>
    </div>
  );
}
