"use client";

import Link from "next/link";

/** Any page that fails to render: a quiet note with Retry instead of a crash screen. */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong loading this page</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">
        It&apos;s usually temporary. Try again, and if it keeps happening, let us know{error.digest ? ` (ref ${error.digest})` : ""}.
      </p>
      <div className="mt-5 flex gap-2">
        <button onClick={reset} className="inline-flex h-9 items-center rounded-full bg-foreground px-4 text-sm font-medium text-background hover:opacity-90">
          Try again
        </button>
        <Link href="/" className="inline-flex h-9 items-center rounded-full border border-border px-4 text-sm hover:bg-muted">
          Go to your posts
        </Link>
      </div>
    </div>
  );
}
