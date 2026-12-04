import { BarChart3, Heart, MessageCircle, Quote, Repeat2, ShieldCheck, Sparkles } from "lucide-react";
import { Mark, XLogo } from "@/components/brand";
import { SigninScene } from "@/components/signin-scene";
import { hasXCredentials } from "@/lib/config";

function SignInButton({ className = "" }: { className?: string }) {
  return (
    <a
      href="/api/auth/x/login"
      className={`inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-foreground px-7 text-[15px] font-semibold text-background shadow-[0_8px_24px_-10px_rgba(0,0,0,0.5)] transition-transform hover:-translate-y-px ${hasXCredentials() ? "" : "pointer-events-none opacity-40"} ${className}`}
    >
      <XLogo className="size-4" />
      Sign in with X
    </a>
  );
}

/** The public homepage for signed-out visitors. Signed-in users never see it ("/" is their Posts page). */
export function Landing() {
  return (
    <div className="min-h-screen overflow-x-hidden bg-card">
      <header className="mx-auto flex max-w-[1120px] items-center justify-between px-5 py-5 sm:px-8">
        <Mark />
        <a href="/login" className="rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
          Sign in
        </a>
      </header>

      <section className="mx-auto max-w-[760px] px-5 pt-10 text-center sm:pt-16">
        <h1 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.03em] text-balance sm:text-[64px]">Find customers in your X posts</h1>
        <p className="mx-auto mt-5 max-w-[540px] text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          See who liked, replied, reposted and quoted your posts, and which of them could actually buy from you.
        </p>
        <div className="mt-8 flex flex-col items-center gap-3">
          <SignInButton />
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" />
            Read-only. We never post, like or DM for you.
          </span>
        </div>
      </section>

      {/* The product, shown on the lighthouse art */}
      <section className="mx-auto mt-14 max-w-[1120px] px-3 sm:mt-16 sm:px-8">
        <div className="relative overflow-hidden rounded-[28px] bg-[#15163a] px-3 pt-8 pb-0 sm:px-14 sm:pt-14">
          <SigninScene className="absolute inset-0 size-full object-cover object-[50%_42%] opacity-90" />
          <div className="relative mx-auto max-w-[720px]">
            <ProductPreview />
          </div>
        </div>
      </section>

      <section className="mx-auto grid max-w-[1120px] gap-8 px-5 py-14 sm:grid-cols-3 sm:px-8 sm:pt-16 sm:pb-12">
        {[
          { n: "1", title: "Connect X", body: "Sign in with X. We only read your posts and who engaged with them." },
          { n: "2", title: "Pick a post", body: "Choose a post that got attention. You see the cost before it runs." },
          { n: "3", title: "Get your customers", body: "Everyone is sorted into Qualified, Maybe and Not a fit, each with a reason." },
        ].map((s) => (
          <div key={s.n} className="flex gap-3.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-[13px] font-semibold tabular-nums">{s.n}</span>
            <div>
              <h3 className="text-[15px] font-semibold tracking-tight">{s.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="mx-auto max-w-[1120px] px-5 sm:px-8">
        <div className="flex flex-col items-center gap-5 border-t border-border py-14 text-center">
          <h2 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Your next customer already liked your post.</h2>
          <SignInButton />
        </div>
      </section>

      <footer className="mx-auto max-w-[1120px] px-5 sm:px-8">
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

const SIGNAL = {
  like: { icon: Heart, label: "Liked", pill: "bg-rose-50 text-rose-700 ring-rose-200" },
  reply: { icon: MessageCircle, label: "Replied", pill: "bg-sky-50 text-sky-700 ring-sky-200" },
  repost: { icon: Repeat2, label: "Reposted", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  quote: { icon: Quote, label: "Quoted", pill: "bg-violet-50 text-violet-700 ring-violet-200" },
};
const VERDICT = {
  qualified: { label: "Qualified", dot: "bg-emerald-500", pill: "bg-emerald-50 text-emerald-800 ring-emerald-600/20" },
  maybe: { label: "Maybe", dot: "bg-amber-400", pill: "bg-amber-50 text-amber-800 ring-amber-500/25" },
  not: { label: "Not a fit", dot: "bg-zinc-400", pill: "bg-zinc-100 text-zinc-600 ring-zinc-500/15" },
};

/** Fictional example leads. */
const LEADS: {
  name: string;
  handle: string;
  bio: string;
  color: string;
  signals: (keyof typeof SIGNAL)[];
  verdict: keyof typeof VERDICT;
  score: number;
  reason: string;
}[] = [
  {
    name: "Jordan Reyes",
    handle: "jordanreyes",
    bio: "Head of Growth at Loopwise · B2B SaaS",
    color: "bg-sky-600",
    signals: ["reply", "like"],
    verdict: "qualified",
    score: 94,
    reason: "Runs growth at a 40-person SaaS and asked how you priced it.",
  },
  {
    name: "Priya Nair",
    handle: "priyabuilds",
    bio: "Founder @ Ledgerline. Hiring our first AE",
    color: "bg-violet-600",
    signals: ["like"],
    verdict: "qualified",
    score: 88,
    reason: "Founder of a seed-stage fintech that is building its first sales team.",
  },
  {
    name: "Sam Ortiz",
    handle: "samortiz",
    bio: "Product designer, agency side",
    color: "bg-amber-600",
    signals: ["repost"],
    verdict: "maybe",
    score: 58,
    reason: "Works with startups as clients. More likely to refer than to buy.",
  },
  {
    name: "Giveaway Hub",
    handle: "free_drops_247",
    bio: "Daily giveaways, follow + RT",
    color: "bg-zinc-400",
    signals: ["like"],
    verdict: "not",
    score: 4,
    reason: "Giveaway account with no company behind it.",
  },
];

function ProductPreview() {
  return (
    <div className="overflow-hidden rounded-t-2xl bg-card text-left shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-black/5">
      {/* The post */}
      <div className="flex gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
          <Sparkles className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[14px] leading-tight">
            <span className="font-semibold">You</span>
            <span className="text-muted-foreground"> @yourhandle · 1d</span>
          </div>
          <p className="mt-1 text-[14px] leading-snug">We rebuilt our onboarding and activation went from 31% to 58%. Here&apos;s exactly what we changed.</p>
          <div className="mt-2.5 flex gap-5 text-[12px] text-muted-foreground tabular-nums">
            <span className="flex items-center gap-1.5">
              <MessageCircle className="size-3.5" />
              38
            </span>
            <span className="flex items-center gap-1.5">
              <Repeat2 className="size-3.5" />
              21
            </span>
            <span className="flex items-center gap-1.5">
              <Heart className="size-3.5" />
              412
            </span>
            <span className="flex items-center gap-1.5">
              <BarChart3 className="size-3.5" />
              48K
            </span>
          </div>
        </div>
      </div>

      {/* Verdict summary */}
      <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border bg-muted/40 px-4 py-2.5 text-[12px] sm:px-5">
        {(
          [
            ["qualified", 14],
            ["maybe", 37],
            ["not", 409],
          ] as const
        ).map(([v, n], i) => (
          <span
            key={v}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 font-medium ${i === 0 ? "bg-card shadow-sm ring-1 ring-border" : "text-muted-foreground"}`}
          >
            <span className={`size-1.5 rounded-full ${VERDICT[v].dot}`} />
            {VERDICT[v].label}
            <span className="text-muted-foreground tabular-nums">{n}</span>
          </span>
        ))}
        <span className="ml-auto hidden shrink-0 text-muted-foreground sm:block">460 people engaged</span>
      </div>

      {/* Leads */}
      <ul className="divide-y divide-border">
        {LEADS.map((l) => {
          const v = VERDICT[l.verdict];
          return (
            <li key={l.handle} className={`flex gap-3 px-4 py-3 sm:px-5 ${l.verdict === "not" ? "opacity-55" : ""}`}>
              <div className={`flex size-9 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold text-white ${l.color}`}>{l.name[0]}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 text-[13px] leading-tight">
                    <div className="truncate">
                      <span className="font-semibold">{l.name}</span>
                      <span className="text-muted-foreground"> @{l.handle}</span>
                    </div>
                    <div className="truncate text-[12px] text-muted-foreground">{l.bio}</div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${v.pill}`}>
                    {v.label} {l.score}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] leading-snug text-foreground/80">{l.reason}</p>
                <div className="mt-1.5 flex gap-1">
                  {l.signals.map((s) => {
                    const S = SIGNAL[s];
                    return (
                      <span key={s} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10.5px] font-medium ring-1 ring-inset ${S.pill}`}>
                        <S.icon className="size-2.5" />
                        {S.label}
                      </span>
                    );
                  })}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
