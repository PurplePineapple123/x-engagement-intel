"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { saveBusinessAction, setActiveBusinessAction, type ActionResult } from "@/app/actions";
import type { Business } from "@/lib/data";

export function BusinessForm({ businesses, active }: { businesses: Business[]; active: Business }) {
  const [editing, setEditing] = useState<Business | null>(active);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const b = editing;

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <div className="flex flex-col gap-1">
        {businesses.map((x) => (
          <button
            key={x.id}
            onClick={() => setEditing(x)}
            className={`flex items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent ${b?.id === x.id ? "bg-accent font-medium" : ""}`}
          >
            {x.name}
            {x.is_active ? <span className="text-[10px] text-emerald-600">active</span> : null}
          </button>
        ))}
        <button onClick={() => setEditing(null)} className="rounded-md px-2 py-1.5 text-left text-sm text-muted-foreground hover:bg-accent">
          + New business
        </button>
      </div>

      <form
        key={b?.id ?? "new"}
        className="flex max-w-2xl flex-col gap-4"
        action={(fd) => start(async () => setMsg(await saveBusinessAction(fd)))}
      >
        <input type="hidden" name="id" value={b?.id ?? ""} />
        <Field label="Company name">
          <Input name="name" defaultValue={b?.name ?? ""} required />
        </Field>
        <Field label="Website">
          <Input name="website" defaultValue={b?.website ?? ""} placeholder="https://" />
        </Field>
        <Field label="Product description">
          <Textarea name="product_description" defaultValue={b?.product_description ?? ""} rows={3} />
        </Field>
        <Field label="Ideal customer profile">
          <Textarea name="icp" defaultValue={b?.icp ?? ""} rows={5} />
        </Field>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Relevant industries" hint="One per line">
            <Textarea name="industries" defaultValue={b?.industries.join("\n") ?? ""} rows={6} />
          </Field>
          <Field label="Buyer roles" hint="One per line">
            <Textarea name="buyer_roles" defaultValue={b?.buyer_roles.join("\n") ?? ""} rows={6} />
          </Field>
          <Field label="Secondary relationships" hint="One per line">
            <Textarea name="secondary_relationships" defaultValue={b?.secondary_relationships.join("\n") ?? ""} rows={6} />
          </Field>
        </div>
        <Field label="Exclusion criteria">
          <Textarea name="exclusions" defaultValue={b?.exclusions ?? ""} rows={3} />
        </Field>
        <div className="flex items-center gap-2">
          <Button disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
          {b && !b.is_active && (
            <Button type="button" variant="outline" disabled={pending} onClick={() => start(async () => setMsg(await setActiveBusinessAction(b.id)))}>
              Make active
            </Button>
          )}
          {msg && <span className={`text-xs ${msg.ok ? "text-muted-foreground" : "text-rose-600"}`}>{msg.ok ? (msg.message ?? "Done.") : msg.error}</span>}
        </div>
        <p className="text-xs text-muted-foreground">
          The ICP is reference material for your manual review. Automated matching against it is disabled until X confirms the use case.
        </p>
      </form>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>
        {label} {hint && <span className="font-normal text-muted-foreground">· {hint}</span>}
      </Label>
      {children}
    </div>
  );
}
