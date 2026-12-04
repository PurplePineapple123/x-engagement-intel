import { Heart, MessageCircle, Repeat2, ShieldCheck } from "lucide-react";
import { LeadToast, Mark, XLogo } from "@/components/brand";
import { SigninScene } from "@/components/signin-scene";
import { hasXCredentials } from "@/lib/config";

const STEPS = [
  {
    title: "Connect X",
    body: "Sign in with your X account. We read your posts and their public engagement, nothing else.",
  },
  {
    title: "Pick a post",
    body: "Choose one post that got attention. You see what the scan costs before anything runs.",
  },
  {
    title: "See who's qualified, and why",
    body: "Everyone who liked, replied, reposted or quoted it, sorted into Qualified, Maybe and Not, each with a one-line reason.",
  },
];

function SignInButton({ className = "" }: { className?: string }) {
  return (
    <a
      href="/api/auth/x/login"
      className={`inline-flex h-11 items-center justify-center gap-2.5 rounded-full bg-foreground px-6 text-sm font-semibold text-background transition-opacity hover:opacity-90 ${hasXCredentials() ? "" : "pointer-events-none opacity-40"} ${className}`}
    >
      <XLogo className="size-4" />
      Sign in with X
    </a>
  );
}

/** The public homepage for signed-out visitors. Signed-in users never see it ("/" is their Posts page). */
export function Landing() {
  return (
    <div className="min-h-screen bg-card">
      <header className="mx-auto flex max-w-[1080px] items-center justify-between px-5 py-5 sm:px-8">
        <Mark />
        <a href="/login" className="text-sm font-medium text-muted-foreground hover:text-foreground">
          Sign in
        </a>
      </header>

      <main className="mx-auto max-w-[1080px] px-5 sm:px-8">
        <section className="grid items-center gap-10 py-8 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:gap-14">
          <div>
            <h1 className="text-[34px] leading-[1.08] font-semibold tracking-tight text-balance sm:text-5xl">Find leads and customers in your X posts.</h1>
            <p className="mt-4 max-w-[460px] text-[15px] leading-relaxed text-muted-foreground sm:text-base">
              Pick a post and see everyone who engaged with it, likes included. We tell you who fits your ideal customer and why.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3">
              <SignInButton />
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5 text-foreground" />
                Read-only. We never post, like or DM for you.
              </span>
            </div>
            <div className="mt-8 flex flex-wrap gap-1.5 text-xs text-muted-foreground">
              {[
                { icon: Heart, label: "Likes" },
                { icon: MessageCircle, label: "Replies" },
                { icon: Repeat2, label: "Reposts and quotes" },
              ].map(({ icon: Icon, label }) => (
                <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1">
                  <Icon className="size-3.5" />
                  {label}
                </span>
              ))}
            </div>
          </div>

          <div className="relative h-[380px] overflow-hidden rounded-2xl bg-[#15163a] shadow-[0_24px_60px_-28px_rgba(21,22,58,0.6)] sm:h-[460px]">
            <SigninScene className="absolute inset-0 size-full object-cover" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/50 via-black/10 to-transparent" />
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-6">
              <LeadToast />
            </div>
          </div>
        </section>

        <section className="border-t border-border py-10 sm:py-14">
          <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">How it works</h2>
          <ol className="mt-5 grid gap-6 sm:grid-cols-3 sm:gap-8">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <div className="flex size-7 items-center justify-center rounded-full bg-foreground text-[13px] font-semibold text-background">{i + 1}</div>
                <h3 className="mt-3 text-[15px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
          <SignInButton className="mt-10" />
        </section>
      </main>

      <footer className="mx-auto max-w-[1080px] px-5 sm:px-8">
        <div className="flex flex-wrap gap-4 border-t border-border py-6 text-xs text-muted-foreground">
        <span>© {new Date().getFullYear()} Engagement Intel</span>
        <a href="/privacy" className="hover:text-foreground">
          Privacy
        </a>
        <a href="/terms" className="hover:text-foreground">
          Terms
        </a>
        </div>
      </footer>
    </div>
  );
}
