"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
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
