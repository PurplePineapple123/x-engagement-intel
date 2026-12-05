"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { Check, Globe, Loader2, RefreshCw, Sparkles, Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  deleteBusinessAction,
  previewIcpAction,
  proposeIcpAction,
  rescoreBusinessAction,
  saveBusinessAction,
  setActiveBusinessAction,
  type ActionResult,
} from "@/app/actions";
import type { Business } from "@/lib/data";
import { ICP_FIELDS, diff, sameValue, type IcpFields, type IcpKey, type IcpProposal } from "@/lib/icp-fields";
import type { Flip } from "@/lib/scoring";

export interface IcpStats {
  scored: number;
  reviewed: number;
  rescoreEstimate: number;
  previewPeople: number;
  previewEstimate: number;
}

const EMPTY_STATS: IcpStats = { scored: 0, reviewed: 0, rescoreEstimate: 0, previewPeople: 0, previewEstimate: 0 };

export function BusinessForm({
  businesses,
  active,
  stats,
  aiOn,
}: {
  businesses: Business[];
  active: Business;
  stats: Record<number, IcpStats>;
  aiOn: boolean;
}) {
  const [editingId, setEditingId] = useState<number | null>(active.id);
  const [creating, setCreating] = useState(false);
  const known = useRef(new Set(businesses.map((b) => b.id)));
  // After a new business is saved, switch to it so a second Save doesn't create another.
  useEffect(() => {
    const fresh = businesses.find((b) => !known.current.has(b.id));
    businesses.forEach((b) => known.current.add(b.id));
    if (fresh && creating) {
      setEditingId(fresh.id);
      setCreating(false);
    }
  }, [businesses, creating]);
  // A deleted business drops out of the list: fall back to the active one.
  const b = creating ? null : (businesses.find((x) => x.id === editingId) ?? businesses.find((x) => x.id === active.id) ?? businesses[0] ?? null);
  const [deleting, setDeleting] = useState<Business | null>(null);
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="grid gap-6 lg:grid-cols-[200px_1fr]">
      <div className="flex flex-col gap-1">
        {businesses.map((x) => (
          <div key={x.id} className={`group flex items-center rounded-md hover:bg-accent ${b?.id === x.id ? "bg-accent font-medium" : ""}`}>
            <button
              onClick={() => {
                setCreating(false);
                setEditingId(x.id);
                setNote(null);
              }}
              className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 py-1.5 text-left text-sm"
            >
              <span className="truncate">{x.name}</span>
              {x.is_active ? <span className="text-[10px] text-emerald-600">active</span> : null}
            </button>
            {businesses.length > 1 && (
              <button
                type="button"
                title="Delete business"
                aria-label={`Delete ${x.name}`}
                onClick={() => setDeleting(x)}
                className="mr-1 grid size-6 shrink-0 place-items-center rounded text-muted-foreground opacity-0 group-hover:opacity-100 hover:bg-black/5 hover:text-rose-600 focus-visible:opacity-100"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        ))}
        <button onClick={() => setCreating(true)} className={`rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent ${creating ? "bg-accent" : ""}`}>
          + New business
        </button>
        {note && <p className="px-2 pt-1 text-xs text-muted-foreground">{note}</p>}
      </div>
      {deleting &&
        createPortal(
          <DeleteBusinessDialog
            business={deleting}
            stats={stats[deleting.id] ?? EMPTY_STATS}
            nextActive={deleting.is_active ? (businesses.find((x) => x.id !== deleting.id)?.name ?? null) : null}
            onClose={() => setDeleting(null)}
            onDeleted={(message) => {
              setDeleting(null);
              setNote(message);
            }}
          />,
          document.body,
        )}
      <Editor key={b?.id ?? "new"} b={b} stats={(b && stats[b.id]) || EMPTY_STATS} aiOn={aiOn} />
    </div>
  );
}

function DeleteBusinessDialog({
  business,
  stats,
  nextActive,
  onClose,
  onDeleted,
}: {
  business: Business;
  stats: IcpStats;
  nextActive: string | null;
  onClose: () => void;
  onDeleted: (message: string) => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !pending && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, pending]);
  const verdicts = stats.scored === 1 ? "1 AI verdict" : `${stats.scored.toLocaleString()} AI verdicts`;
  const confirm = () =>
    start(async () => {
      setError(null);
      const r = await deleteBusinessAction(business.id);
      if (!r.ok) return setError(r.error);
      onDeleted(r.message ?? "Deleted.");
    });
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-[18vh]" onMouseDown={(e) => e.target === e.currentTarget && !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="delete-biz-title" className="w-full max-w-[440px] rounded-xl border border-border bg-card p-5 shadow-xl">
        <h2 id="delete-biz-title" className="text-[15px] font-semibold">
          Delete {business.name}?
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          This removes its ICP and enrichment rules, plus everything stored for this business:{" "}
          {stats.scored ? `${verdicts}${stats.reviewed ? ` (${stats.reviewed.toLocaleString()} you corrected)` : ""}` : "its AI verdicts"}, reviews, outcomes and
          enrichment results. Your posts, leads and followers stay.
        </p>
        {nextActive && (
          <p className="mt-2 text-sm text-muted-foreground">
            It&apos;s your active business, so <span className="font-medium text-foreground">{nextActive}</span> becomes active.
          </p>
        )}
        {error && <p className="mt-2 text-xs text-rose-600">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={pending} onClick={confirm} className="bg-rose-600 text-white hover:bg-rose-700">
            {pending && <Loader2 className="size-3.5 animate-spin" />}
            {pending ? "Deleting…" : "Delete business"}
          </Button>
        </div>
      </div>
    </div>
  );
}

const fieldsFrom = (b: Business | null): IcpFields => {
  const text = (v: string | string[] | null | undefined) => (Array.isArray(v) ? v.join("\n") : (v ?? ""));
  return Object.fromEntries(ICP_FIELDS.map(({ key }) => [key, text(b?.[key] as string | string[] | null)])) as IcpFields;
};

const LIST = new Map<IcpKey, boolean>(ICP_FIELDS.map((f) => [f.key, f.list]));
const LABEL = new Map<IcpKey, string>(ICP_FIELDS.map((f) => [f.key, f.label]));
const changed = (a: IcpFields, c: IcpFields) => ICP_FIELDS.some(({ key, list }) => !sameValue(a[key], c[key], list));
const money = (n: number) => (n < 0.01 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`);

type Preview = Extract<Awaited<ReturnType<typeof previewIcpAction>>, { ok: true }>;

function Editor({ b, stats, aiOn }: { b: Business | null; stats: IcpStats; aiOn: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(b?.name ?? "");
  const [website, setWebsite] = useState(b?.website ?? "");
  const [fields, setFields] = useState<IcpFields>(() => fieldsFrom(b));
  const [saved, setSaved] = useState<IcpFields>(() => fieldsFrom(b));
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);

  // AI
  const [instruction, setInstruction] = useState("");
  const [asking, setAsking] = useState<IcpProposal["source"] | null>(null);
  const [aiError, setAiError] = useState<{ text: string; retry: () => void } | null>(null);
  const [proposal, setProposal] = useState<IcpProposal | null>(null);
  const [picked, setPicked] = useState<Set<IcpKey>>(new Set());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  // After an ICP change is saved: offer a re-score, and an undo back to what was saved before.
  const [after, setAfter] = useState<{ undo: IcpFields } | null>(null);
  const [rescoring, setRescoring] = useState(false);
  const [rescoreMsg, setRescoreMsg] = useState<ActionResult | null>(null);

  const set = (k: IcpKey, v: string) => setFields((f) => ({ ...f, [k]: v }));
  const withPicked = (base: IcpFields) => {
    const next = { ...base };
    for (const c of proposal?.changes ?? []) if (picked.has(c.field)) next[c.field] = c.value;
    return next;
  };

  const save = (next: IcpFields, after?: () => void) => {
    const form = formRef.current;
    if (!form) return;
    const fd = new FormData(form);
    for (const { key } of ICP_FIELDS) fd.set(key, next[key]);
    const before = saved;
    start(async () => {
      const r = await saveBusinessAction(fd);
      setMsg(r);
      if (!r.ok) return;
      setFields(next);
      setSaved(next);
      after?.();
      setRescoreMsg(null);
      if (b && changed(before, next)) setAfter({ undo: before });
    });
  };

  const ask = (kind: IcpProposal["source"]) => {
    setAsking(kind);
    setAiError(null);
    setPreview(null);
    proposeIcpAction({ kind, businessId: b?.id ?? null, name, website, fields, instruction: kind === "edit" ? instruction : undefined })
      .then((r) => {
        if (!r.ok) return setAiError({ text: r.error, retry: () => ask(kind) });
        if (!r.proposal.changes.length) {
          setProposal(null);
          return setAiError({ text: r.proposal.summary || "No changes suggested.", retry: () => ask(kind) });
        }
        setProposal(r.proposal);
        setPicked(new Set(r.proposal.changes.map((c) => c.field)));
        if (kind === "edit") setInstruction("");
      })
      .catch(() => setAiError({ text: "Couldn't reach the AI.", retry: () => ask(kind) }))
      .finally(() => setAsking(null));
  };

  const runPreview = () => {
    if (!b) return;
    setPreviewing(true);
    setAiError(null);
    previewIcpAction(b.id, withPicked(fields))
      .then((r) => (r.ok ? setPreview(r) : setAiError({ text: r.error, retry: runPreview })))
      .catch(() => setAiError({ text: "Couldn't run the preview.", retry: runPreview }))
      .finally(() => setPreviewing(false));
  };

  const accept = () => {
    save(withPicked(fields), () => {
      setProposal(null);
      setPreview(null);
    });
  };

  const rescore = () => {
    if (!b) return;
    setRescoring(true);
    rescoreBusinessAction(b.id)
      .then((r) => {
        setRescoreMsg(r);
        if (r.ok) setAfter(null);
      })
      .finally(() => setRescoring(false));
  };

  const busy = asking !== null || previewing;
  const canRecalibrate = Boolean(b) && stats.reviewed > 0;

  return (
    <form ref={formRef} className="flex max-w-3xl flex-col gap-3.5" onSubmit={(e) => (e.preventDefault(), save(fields))}>
      <input type="hidden" name="id" value={b?.id ?? ""} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company name">
          <Input name="name" value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="Website">
          <Input name="website" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://" />
        </Field>
      </div>

      {aiOn && (
        <div className="rounded-lg border border-violet-200 bg-violet-50/50 p-2">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Sparkles className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-violet-500" />
              <Input
                value={instruction}
                onChange={(e) => setInstruction(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (instruction.trim() && !busy) ask("edit");
                  }
                }}
                placeholder="Tell the AI what to change, e.g. include B2B SaaS that bills subscriptions on Stripe, exclude agencies"
                className="pl-8"
                aria-label="Change the ICP with AI"
              />
            </div>
            <Button type="button" size="default" disabled={busy || !instruction.trim()} onClick={() => ask("edit")}>
              {asking === "edit" ? <Loader2 className="animate-spin" /> : null}
              {asking === "edit" ? "Thinking…" : "Propose"}
            </Button>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs">
            <button
              type="button"
              disabled={busy || !canRecalibrate}
              onClick={() => ask("recalibrate")}
              className="inline-flex items-center gap-1 text-violet-700 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
              title={canRecalibrate ? "Learn from the leads you marked Qualified, Maybe or Not a fit" : "Mark a few leads Qualified, Maybe or Not a fit first"}
            >
              {asking === "recalibrate" ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Recalibrate from {stats.reviewed} review{stats.reviewed === 1 ? "" : "s"}
            </button>
            <button
              type="button"
              disabled={busy || !website.trim()}
              onClick={() => ask("website")}
              className="inline-flex items-center gap-1 text-violet-700 hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
              title={website.trim() ? `Read ${website.trim()} and draft the ICP from it` : "Add the website first"}
            >
              {asking === "website" ? <Loader2 className="size-3.5 animate-spin" /> : <Globe className="size-3.5" />}
              Draft from website
            </button>
            <span className="ml-auto text-muted-foreground">Proposals are about $0.03 each. Nothing changes until you accept.</span>
          </div>
          {aiError && (
            <p className="mt-1.5 px-1 text-xs text-rose-600">
              {aiError.text}{" "}
              <button type="button" className="underline" onClick={aiError.retry}>
                Retry
              </button>
            </p>
          )}
        </div>
      )}

      {proposal && (
        <ProposalPanel
          proposal={proposal}
          current={fields}
          picked={picked}
          toggle={(k) => setPicked((p) => (p.has(k) ? (p.delete(k), new Set(p)) : new Set(p.add(k))))}
          onAccept={accept}
          onDiscard={() => (setProposal(null), setPreview(null))}
          onPreview={b && stats.scored > 0 ? runPreview : null}
          previewing={previewing}
          preview={preview}
          stats={stats}
          saving={pending}
        />
      )}

      {after && b && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs">
          <Check className="size-3.5 text-emerald-600" />
          <span>
            ICP saved.{" "}
            {stats.scored > 0 ? `Your ${stats.scored} scored ${stats.scored === 1 ? "person still uses" : "people still use"} the old ICP.` : "New scans will use it."}
          </span>
          <span className="ml-auto flex items-center gap-1.5">
            {stats.scored > 0 && (
              <Button type="button" size="sm" disabled={rescoring} onClick={rescore}>
                {rescoring ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                {rescoring ? `Re-scoring ${stats.scored}…` : `Re-score ${stats.scored} · ${money(stats.rescoreEstimate)}`}
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" disabled={rescoring || pending} onClick={() => save(after.undo, () => setAfter(null))}>
              <Undo2 /> Undo
            </Button>
          </span>
        </div>
      )}
      {rescoreMsg && <p className={`text-xs ${rescoreMsg.ok ? "text-muted-foreground" : "text-rose-600"}`}>{rescoreMsg.ok ? rescoreMsg.message : rescoreMsg.error}</p>}

      <Field label="Product description">
        <Textarea name="product_description" value={fields.product_description} onChange={(e) => set("product_description", e.target.value)} rows={2} />
      </Field>
      <Field label="Ideal customer profile">
        <Textarea name="icp" value={fields.icp} onChange={(e) => set("icp", e.target.value)} rows={4} />
      </Field>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="Relevant industries" hint="One per line">
          <Textarea name="industries" value={fields.industries} onChange={(e) => set("industries", e.target.value)} rows={5} />
        </Field>
        <Field label="Buyer roles" hint="One per line">
          <Textarea name="buyer_roles" value={fields.buyer_roles} onChange={(e) => set("buyer_roles", e.target.value)} rows={5} />
        </Field>
        <Field label="Secondary relationships" hint="Partners, investors">
          <Textarea name="secondary_relationships" value={fields.secondary_relationships} onChange={(e) => set("secondary_relationships", e.target.value)} rows={5} />
        </Field>
      </div>
      <Field label="Exclusion criteria">
        <Textarea name="exclusions" value={fields.exclusions} onChange={(e) => set("exclusions", e.target.value)} rows={2} />
      </Field>
      <div className="mt-1 border-t border-border pt-3">
        <div className="text-sm font-medium">Enrichment scoring</div>
        <p className="mt-0.5 mb-2.5 text-xs text-muted-foreground">
          When you enrich a lead we crawl their website and check it against these rules. Matching rules add their points; a matching
          &ldquo;discard&rdquo; rule drops the lead (e.g. a competitor). Leads that reach the pass score go on to the email lookup.
        </p>
        <Field label="Rules" hint="One per line: condition => points, or condition => discard">
          <Textarea
            name="enrich_rules"
            value={fields.enrich_rules}
            onChange={(e) => set("enrich_rules", e.target.value)}
            rows={6}
            className="font-mono text-xs"
            placeholder={"Has a mobile app => 8.5\nSells failed payment recovery (competitor) => discard"}
          />
        </Field>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <Field label="Pass score">
            <Input name="enrich_threshold" type="number" step="0.5" defaultValue={b?.enrich_threshold ?? 8} />
          </Field>
          <Field label="Post keywords" hint="Comma separated">
            <Input name="enrich_keywords" value={fields.enrich_keywords} onChange={(e) => set("enrich_keywords", e.target.value)} placeholder="subscription, billing, stripe" />
          </Field>
          <Field label="Points if their posts mention one">
            <Input name="enrich_keyword_points" type="number" step="0.5" defaultValue={b?.enrich_keyword_points ?? 3} />
          </Field>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
        {b && !b.is_active && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => start(async () => setMsg(await setActiveBusinessAction(b.id)))}>
            Make active
          </Button>
        )}
        {msg && <span className={`text-xs ${msg.ok ? "text-muted-foreground" : "text-rose-600"}`}>{msg.ok ? (msg.message ?? "Done.") : msg.error}</span>}
        <span className="ml-auto text-xs text-muted-foreground">AI scoring reads this ICP to sort people into qualified, maybe and not a fit.</span>
      </div>
    </form>
  );
}

const VERDICT_LABEL: Record<string, string> = { qualified: "Qualified", maybe: "Maybe", not: "Not a fit" };
const VERDICT_TONE: Record<string, string> = { qualified: "text-emerald-700", maybe: "text-amber-700", not: "text-muted-foreground" };

function ProposalPanel({
  proposal,
  current,
  picked,
  toggle,
  onAccept,
  onDiscard,
  onPreview,
  previewing,
  preview,
  stats,
  saving,
}: {
  proposal: IcpProposal;
  current: IcpFields;
  picked: Set<IcpKey>;
  toggle: (k: IcpKey) => void;
  onAccept: () => void;
  onDiscard: () => void;
  onPreview: (() => void) | null;
  previewing: boolean;
  preview: Preview | null;
  stats: IcpStats;
  saving: boolean;
}) {
  const n = proposal.changes.filter((c) => picked.has(c.field)).length;
  const [allFlips, setAllFlips] = useState(false);
  const flips = preview ? (allFlips ? preview.flips : preview.flips.slice(0, 8)) : [];
  return (
    <div className="rounded-lg border border-violet-200 bg-white">
      <div className="flex items-start gap-2 border-b border-violet-100 px-3 py-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-violet-500" />
        <p className="flex-1 text-sm">{proposal.summary}</p>
        <span className="shrink-0 text-[11px] text-muted-foreground">{money(proposal.costUsd)}</span>
      </div>
      <div className="divide-y divide-border">
        {proposal.changes.map((c) => (
          <label key={c.field} className={`flex cursor-pointer gap-2 px-3 py-2 ${picked.has(c.field) ? "" : "opacity-50"}`}>
            <input type="checkbox" className="mt-0.5 accent-violet-600" checked={picked.has(c.field)} onChange={() => toggle(c.field)} />
            <div className="min-w-0 flex-1">
              <div className="text-xs">
                <span className="font-medium">{LABEL.get(c.field)}</span> <span className="text-muted-foreground">· {c.why}</span>
              </div>
              <Diff before={current[c.field]} after={c.value} list={LIST.get(c.field)!} />
            </div>
          </label>
        ))}
      </div>

      {preview && (
        <div className="border-t border-violet-100 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-baseline gap-x-3">
            {preview.reviewed > 0 && (
              <span>
                Agrees with your reviews:{" "}
                <b className="tabular-nums">
                  {preview.agreeBefore}/{preview.reviewed}
                </b>{" "}
                →{" "}
                <b className={`tabular-nums ${preview.agreeAfter > preview.agreeBefore ? "text-emerald-700" : preview.agreeAfter < preview.agreeBefore ? "text-rose-600" : ""}`}>
                  {preview.agreeAfter}/{preview.reviewed}
                </b>
              </span>
            )}
            <span className="text-muted-foreground">
              {preview.flips.length} of {preview.tested} verdicts would change · {money(preview.costUsd)}
            </span>
          </div>
          {flips.length > 0 && (
            <ul className="mt-1.5 space-y-1">
              {flips.map((f) => (
                <FlipRow key={f.account_id} f={f} />
              ))}
            </ul>
          )}
          {preview.flips.length > 8 && (
            <button type="button" className="mt-1 text-violet-700 hover:underline" onClick={() => setAllFlips((v) => !v)}>
              {allFlips ? "Show fewer" : `Show all ${preview.flips.length}`}
            </button>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 border-t border-violet-100 bg-violet-50/40 px-3 py-2">
        <Button type="button" size="sm" disabled={!n || saving} onClick={onAccept}>
          <Check /> {saving ? "Saving…" : `Accept ${n} change${n === 1 ? "" : "s"} and save`}
        </Button>
        {onPreview && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!n || previewing}
            onClick={onPreview}
            title="Scores a sample of people you already scored with the proposed ICP, without saving, so you can see whose verdict would change"
          >
            {previewing ? <Loader2 className="animate-spin" /> : null}
            {previewing ? "Testing…" : `${preview ? "Test again" : "Test"} on ${stats.previewPeople} people · ${money(stats.previewEstimate)}`}
          </Button>
        )}
        <Button type="button" size="sm" variant="ghost" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </div>
  );
}

function FlipRow({ f }: { f: Flip }) {
  const fixes = f.yours && f.after === f.yours;
  return (
    <li className="flex items-baseline gap-2">
      <span className="w-40 shrink-0 truncate">
        <a href={`/people/${encodeURIComponent(f.account_id)}`} className="font-medium hover:underline">
          {f.name || f.username}
        </a>{" "}
        <span className="text-muted-foreground">@{f.username}</span>
      </span>
      <span className="w-44 shrink-0">
        <span className={VERDICT_TONE[f.before]}>{VERDICT_LABEL[f.before]}</span> → <b className={VERDICT_TONE[f.after]}>{VERDICT_LABEL[f.after]}</b>
      </span>
      <span className={`w-36 shrink-0 whitespace-nowrap ${fixes ? "text-emerald-700" : f.yours ? "text-rose-600" : "text-muted-foreground"}`}>
        {f.yours ? (fixes ? "matches your review" : `you said ${VERDICT_LABEL[f.yours]}`) : ""}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground" title={f.reason}>
        {f.reason}
      </span>
    </li>
  );
}

function Diff({ before, after, list }: { before: string; after: string; list: boolean }) {
  const parts = diff(before, after, list);
  if (list) {
    return (
      <ul className="mt-1 font-mono text-[11.5px] leading-5">
        {parts.map((p, i) => (
          <li key={i} className={p.kind === "add" ? "bg-emerald-50 text-emerald-800" : p.kind === "del" ? "bg-rose-50 text-rose-700 line-through" : "text-muted-foreground"}>
            <span className="inline-block w-4 select-none text-center">{p.kind === "add" ? "+" : p.kind === "del" ? "−" : ""}</span>
            {p.text}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <p className="mt-1 text-[13px] leading-5 whitespace-pre-wrap">
      {parts.map((p, i) =>
        p.kind === "same" ? (
          <span key={i} className="text-muted-foreground">
            {p.text}
          </span>
        ) : (
          <span key={i} className={p.kind === "add" ? "rounded-sm bg-emerald-100 text-emerald-900" : "rounded-sm bg-rose-100 text-rose-700 line-through"}>
            {p.text}
          </span>
        ),
      )}
    </p>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label>
        {label} {hint && <span className="font-normal text-muted-foreground">· {hint}</span>}
      </Label>
      {children}
    </div>
  );
}
