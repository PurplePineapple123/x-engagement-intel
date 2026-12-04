import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center px-6 text-center">
      <div className="text-sm font-medium text-muted-foreground">404</div>
      <h1 className="mt-1 text-xl font-semibold">This page doesn&apos;t exist</h1>
      <p className="mt-2 max-w-sm text-sm text-muted-foreground">The link may be old, or the post or person may belong to a different account.</p>
      <Link href="/" className="mt-5 inline-flex h-9 items-center rounded-full bg-foreground px-4 text-sm font-medium text-background hover:opacity-90">
        Back to your posts
      </Link>
    </div>
  );
}
