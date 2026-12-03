import * as React from "react";
import { cn } from "@/lib/utils";

// Native select styled like shadcn/ui. Swap for the Radix version via `npx shadcn add select` if needed.
export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-8 rounded-md border border-border bg-background px-2 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
      {...props}
    />
  );
}
