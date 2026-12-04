import Link from "next/link";
import { Sparkles } from "lucide-react";

/** Shared frame for the public Privacy and Terms pages: readable column, works signed in or out. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-card">
      <div className="mx-auto max-w-2xl px-5 py-8 sm:py-12">
        <Link href="/" className="mb-10 flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background">
            <Sparkles className="size-4" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">Engagement Intel</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Last updated {updated}</p>
        <div className="mt-8 space-y-6 text-[15px] leading-relaxed text-foreground/90 [&_a]:underline [&_h2]:mb-2 [&_h2]:text-base [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1">
          {children}
        </div>
        <div className="mt-12 flex gap-4 border-t border-border pt-6 text-xs text-muted-foreground">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}

export function Contact({ support }: { support: { label: string; href: string | null } }) {
  return support.href ? (
    <a href={support.href} target={support.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer">
      {support.label}
    </a>
  ) : (
    <>{support.label}</>
  );
}
