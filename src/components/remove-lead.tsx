"use client";

import { useState, useTransition } from "react";
import { EyeOff, RotateCcw } from "lucide-react";
import { removeLeadsAction, restoreLeadsAction, setResurfaceRemovedAction } from "@/app/actions";
import { cn } from "@/lib/utils";

/** Remove / Restore for one person (person page). */
export function RemoveLeadButton({ id, removed }: { id: string; removed: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState(false);
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-muted-foreground">Couldn&apos;t save.</span>}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await (removed ? restoreLeadsAction([id]) : removeLeadsAction([id]));
            setError(!r.ok);
          })
        }
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm disabled:opacity-60",
          removed ? "font-medium text-foreground hover:bg-muted" : "text-muted-foreground hover:text-foreground",
        )}
        title={removed ? "Put them back in your leads" : "Remove from your leads. They stay gone on rescans; restore any time."}
      >
        {removed ? <RotateCcw className="size-3.5" /> : <EyeOff className="size-3.5" />}
        {removed ? "Restore" : "Remove"}
      </button>
    </span>
  );
}

/** Setting: flag removed people who reply or quote again, instead of hiding them silently. */
export function ResurfaceToggle({ on }: { on: boolean }) {
  const [value, setValue] = useState(on);
  const [, start] = useTransition();
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-muted-foreground select-none" title="Shows a notice on All leads when it happens">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => {
          const v = e.target.checked;
          setValue(v);
          start(async () => {
            const r = await setResurfaceRemovedAction(v);
            if (!r.ok) setValue(!v);
          });
        }}
        className="size-3.5 accent-foreground"
      />
      Tell me if someone I removed replies or quotes again
    </label>
  );
}
