"use client";

import { useState, useTransition } from "react";
import { Check, Copy } from "lucide-react";
import { control } from "@/components/ui/control";
import { cn } from "@/lib/utils";
import { disconnectAiApp } from "@/app/ai/actions";

export function CopyField({ value, label }: { value: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg border border-border bg-muted/50 px-2.5 py-1.5 font-mono text-[12.5px]">{value}</code>
      <button
        type="button"
        className={control}
        onClick={async () => {
          await navigator.clipboard.writeText(value).catch(() => {});
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? <Check /> : <Copy />}
        {done ? "Copied" : (label ?? "Copy")}
      </button>
    </div>
  );
}

export function CopyBlock({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="relative">
      <pre className="overflow-x-auto rounded-lg border border-border bg-muted/50 px-3 py-2 pr-20 font-mono text-[12px] leading-relaxed">{value}</pre>
      <button
        type="button"
        className={cn(control, "absolute top-1.5 right-1.5 h-7 px-2 text-xs")}
        onClick={async () => {
          await navigator.clipboard.writeText(value).catch(() => {});
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        }}
      >
        {done ? <Check /> : <Copy />}
        {done ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export type Client = { id: string; name: string; steps: React.ReactNode; snippet?: string };

export function ClientTabs({ clients }: { clients: Client[] }) {
  const [tab, setTab] = useState(clients[0].id);
  const c = clients.find((x) => x.id === tab)!;
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1 border-b border-border">
        {clients.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setTab(x.id)}
            className={cn(
              "-mb-px border-b-2 px-2.5 py-1.5 text-[13px] font-medium",
              tab === x.id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {x.name}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-2.5 text-sm">
        {c.steps}
        {c.snippet && <CopyBlock value={c.snippet} />}
      </div>
    </div>
  );
}

export function DisconnectButton({ clientId }: { clientId: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" className={control} disabled={pending} onClick={() => start(() => disconnectAiApp(clientId))}>
      {pending ? "Disconnecting…" : "Disconnect"}
    </button>
  );
}
