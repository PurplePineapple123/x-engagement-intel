"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { disconnectAction, purgeLiveDataAction, resetSyntheticAction, type ActionResult } from "@/app/actions";

export function ConnectActions({ connected }: { connected: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {connected && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => setMsg(await disconnectAction()))}>
            Disconnect X
          </Button>
        )}
        {confirmPurge ? (
          <Button size="sm" variant="destructive" disabled={pending} onClick={() => start(async () => (setMsg(await purgeLiveDataAction()), setConfirmPurge(false)))}>
            Confirm: delete all live X data
          </Button>
        ) : (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setConfirmPurge(true)}>
            Delete all live X data…
          </Button>
        )}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => setMsg(await resetSyntheticAction()))}>
          Reset synthetic data
        </Button>
      </div>
      {msg && <div className={`text-xs ${msg.ok ? "text-muted-foreground" : "text-rose-600"}`}>{msg.ok ? msg.message : msg.error}</div>}
    </div>
  );
}
