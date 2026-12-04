"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { Popover } from "@/components/ui/popover";
import { scorePostAction } from "@/app/actions";

/** Scores the people on a post who have no AI verdict yet, or re-scores everyone. */
export function ScoreButton({
  postId,
  unscored,
  returning = 0,
  estimate,
  scoredAny,
}: {
  postId: string;
  /** People to score, including returning ones. */
  unscored: number;
  /** Already-scored people who have since engaged with more of your posts, so their score should weigh that. */
  returning?: number;
  estimate: number;
  scoredAny: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  const go = (rescore: boolean) =>
    start(async () => {
      const r = await scorePostAction(postId, rescore);
      setMsg(r.ok ? (r.message ?? null) : r.error);
      router.refresh();
    });
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-1">
        {unscored > 0 && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => go(false)} title={`People on this post the AI has not scored yet. About $${estimate.toFixed(3)} in AI cost${returning ? `. Includes ${returning} returning ${returning === 1 ? "person" : "people"} whose score will now weigh their repeat engagement.` : ""}`}>
            {pending ? "Scoring…" : `Score ${unscored} new ${unscored === 1 ? "person" : "people"} · $${estimate.toFixed(2)}`}
          </Button>
        )}
        {scoredAny && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => go(true)} title="Re-score everyone, using your corrections as examples">
            Re-score all
          </Button>
        )}
      </div>
      {msg && <span className="text-[11px] text-muted-foreground">{msg}</span>}
    </div>
  );
}

/** The same scoring actions tucked into a quiet "AI" menu, for the post page header. */
export function ScoreMenu({ postId, unscored, returning = 0, estimate, scoredAny }: Parameters<typeof ScoreButton>[0]) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const go = (rescore: boolean) =>
    start(async () => {
      const r = await scorePostAction(postId, rescore);
      setMsg(r.ok ? (r.message ?? null) : r.error);
      setOpen(false);
      router.refresh();
    });
  if (!unscored && !scoredAny) return null;
  const item = "flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left text-[13px] hover:bg-muted disabled:opacity-50";
  return (
    <div className="relative">
      <button ref={anchor} type="button" className={control} disabled={pending} onClick={() => setOpen((o) => !o)} title={msg ?? undefined} aria-haspopup="menu" aria-expanded={open}>
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {pending ? "Scoring…" : unscored > 0 ? `Score ${unscored} new` : "AI score"}
        <ChevronDown className="size-3.5" />
      </button>
      <Popover anchor={anchor} open={open} onClose={() => setOpen(false)} role="menu" className="w-64 rounded-xl border border-border bg-card p-1 shadow-lg">
          {unscored > 0 && (
            <button type="button" role="menuitem" className={item} onClick={() => go(false)}>
              <span>
                Score {unscored} new {unscored === 1 ? "person" : "people"}
                {returning > 0 && <span className="block text-xs text-muted-foreground">Includes {returning} returning</span>}
              </span>
              <span className="tabular-nums text-muted-foreground">${estimate.toFixed(2)}</span>
            </button>
          )}
          {scoredAny && (
            <button type="button" role="menuitem" className={item} onClick={() => go(true)}>
              <span>
                Re-score everyone
                <span className="block text-xs text-muted-foreground">Uses your corrections as examples</span>
              </span>
            </button>
          )}
          {msg && <p className="border-t border-border px-2.5 py-2 text-xs text-muted-foreground">{msg}</p>}
      </Popover>
    </div>
  );
}
