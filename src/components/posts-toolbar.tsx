"use client";

import { useState, useTransition } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addPostAction, syncPostsAction, type ActionResult } from "@/app/actions";

export function PostsToolbar({ mode, syncEstimate }: { mode: "live" | "synthetic"; syncEstimate: string }) {
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => {
              const r = await addPostAction(url);
              setMsg(r);
              if (r.ok) setUrl("");
            });
          }}
        >
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a post URL from your account" className="h-9 w-72 bg-card text-sm" />
          <Button size="sm" variant="outline" disabled={pending || !url}>
            Add post
          </Button>
        </form>
        <Button size="sm" disabled={pending} onClick={() => start(async () => setMsg(await syncPostsAction()))} title={syncEstimate}>
          <RefreshCw className={pending ? "animate-spin" : ""} />
          Sync recent posts
        </Button>
      </div>
      <div className="text-[11px] text-muted-foreground">
        {msg ? (msg.ok ? msg.message : <span className="text-rose-600">{msg.error}</span>) : mode === "live" ? syncEstimate : "Synthetic mode: no X API calls are made."}
      </div>
    </div>
  );
}
