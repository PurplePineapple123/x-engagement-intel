"use client";

import { useTransition } from "react";
import { Select } from "@/components/ui/select";
import { setCategoryAction } from "@/app/actions";

export const CATEGORIES = [
  { value: "", label: "+ Tag" },
  { value: "broad", label: "Broad / viral" },
  { value: "industry", label: "Industry" },
  { value: "product", label: "Product / educational" },
];

export function CategorySelect({ postId, value }: { postId: string; value: string | null }) {
  const [pending, start] = useTransition();
  return (
    <Select
      defaultValue={value ?? ""}
      disabled={pending}
      onChange={(e) => start(async () => void (await setCategoryAction(postId, e.target.value)))}
      aria-label="Experiment category"
      title="Tag this post to compare post types on Economics"
      className={value ? "field-sizing-content h-6 border-transparent bg-muted px-1.5 text-muted-foreground hover:border-border" : "field-sizing-content h-6 border-transparent bg-transparent px-1 text-muted-foreground/70 hover:border-border hover:text-foreground"}
    >
      {CATEGORIES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}
