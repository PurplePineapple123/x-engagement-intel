import { BarChart3, Heart, MessageCircle, Quote, Repeat2, ShieldCheck, Sparkles } from "lucide-react";
import Image from "next/image";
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

/** Fictional example people. Photos are AI-generated faces of people who don't exist. */
const LEADS: {
  name: string;
  handle: string;
  role: string;
  photo: string;
  signals: (keyof typeof SIGNAL)[];
  verdict: keyof typeof VERDICT;
  score: number;
  reason: string;
  reply?: string;
}[] = [
  {
    name: "Jordan Reyes",
    handle: "jordanreyes",
    role: "Head of Growth, Loopwise",
    photo: "/landing/jordan.jpg",
    signals: ["reply", "like"],
    verdict: "qualified",
    score: 94,
    reason: "Runs growth at a 40-person B2B SaaS and is shopping for a tool now.",
    reply: "How are you pricing this? We're looking at options for Q1.",
  },
  {
    name: "Hannah Weiss",
    handle: "hannahweiss",
    role: "VP Marketing, Fieldnote",
    photo: "/landing/hannah.jpg",
    signals: ["like"],
    verdict: "qualified",
    score: 91,
    reason: "Leads marketing at a Series A startup in your exact category.",
  },
  {
    name: "Priya Nair",
    handle: "priyabuilds",
    role: "Founder, Ledgerline",
    photo: "/landing/priya.jpg",
    signals: ["quote", "like"],
    verdict: "qualified",
    score: 88,
    reason: "Seed-stage fintech founder hiring a first sales team.",
  },
  {
    name: "Sam Ortiz",
    handle: "samortiz",
    role: "Product designer, agency",
    photo: "/landing/sam.jpg",
    signals: ["repost"],
    verdict: "maybe",
    score: 58,
    reason: "Works with startups as clients. More likely to refer than to buy.",
  },
];

function Photo({ src, size }: { src: string; size: number }) {
  return <Image src={src} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
}

function ProductPreview() {
  return (
    <div className="overflow-hidden rounded-t-2xl bg-card text-left shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-black/5">
      {/* The post */}
      <div className="flex gap-3 px-5 pt-5 pb-4">
        <Photo src="/landing/author.jpg" size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] leading-tight">
            <span className="font-semibold">Alex Morgan</span>
            <span className="text-muted-foreground"> @alexmorgan · 1d</span>
          </div>
          <p className="mt-1 text-[15px] leading-snug">We rebuilt our onboarding and activation went from 31% to 58%. Here&apos;s exactly what we changed.</p>
          <div className="mt-3 flex gap-6 text-[13px] text-muted-foreground tabular-nums">
            {[
              { icon: MessageCircle, n: "38" },
              { icon: Repeat2, n: "21" },
              { icon: Heart, n: "412" },
              { icon: BarChart3, n: "48K" },
            ].map(({ icon: Icon, n }) => (
              <span key={n} className="flex items-center gap-1.5">
                <Icon className="size-4" />
                {n}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Verdict summary */}
      <div className="flex items-center gap-1 border-y border-border bg-muted/50 px-3 py-2 text-[12px] sm:px-5 sm:text-[12.5px]">
        {(
          [
            ["qualified", 14],
            ["maybe", 37],
            ["not", 409],
          ] as const
        ).map(([v, n], i) => (
          <span
            key={v}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-1 font-medium sm:px-2.5 ${i === 0 ? "bg-card text-foreground shadow-sm ring-1 ring-border" : "text-muted-foreground"}`}
          >
            <span className={`size-1.5 rounded-full ${VERDICT[v].dot}`} />
            {VERDICT[v].label}
            <span className="font-normal text-muted-foreground tabular-nums">{n}</span>
          </span>
        ))}
        <span className="ml-auto hidden shrink-0 text-muted-foreground sm:block">460 people engaged</span>
      </div>

      {/* Leads */}
      <ul className="divide-y divide-border">
        {LEADS.map((l) => {
          const v = VERDICT[l.verdict];
          return (
            <li key={l.handle} className="flex gap-3 px-5 py-3.5">
              <Photo src={l.photo} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 text-[13.5px] leading-tight">
                    <div className="truncate">
                      <span className="font-semibold">{l.name}</span>
                      <span className="text-muted-foreground"> @{l.handle}</span>
                    </div>
                    <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{l.role}</div>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset ${v.pill}`}>
                    {v.label} {l.score}
                  </span>
                </div>
                {l.reply && <p className="mt-2 rounded-lg bg-muted/70 px-3 py-1.5 text-[13px] leading-snug">{l.reply}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  {l.signals.map((s) => {
                    const S = SIGNAL[s];
                    return (
                      <span key={s} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${S.pill}`}>
                        <S.icon className="size-3" />
                        {S.label}
                      </span>
                    );
                  })}
                  <span className="flex min-w-0 items-start gap-1 text-[12.5px] leading-snug text-foreground/75">
                    <Sparkles className="mt-[3px] size-3 shrink-0 text-muted-foreground" />
                    {l.reason}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
