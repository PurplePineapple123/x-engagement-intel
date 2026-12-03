"use client";

import { useTransition } from "react";
import { Select } from "@/components/ui/select";
import { setCategoryAction } from "@/app/actions";

export const CATEGORIES = [
  { value: "", label: "Uncategorized" },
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
    >
      {CATEGORIES.map((c) => (
        <option key={c.value} value={c.value}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}
