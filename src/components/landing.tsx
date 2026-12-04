import { ArrowRight, ChevronDown, Loader2, AtSign, BarChart3, Building2, Check, Download, Heart, Mail, MessageCircle, Quote, Repeat2, Search, Sparkles, Target, UserPlus, Users, Zap } from "lucide-react";
import Image from "next/image";
import type { CSSProperties as _C, ReactNode } from "react";
import { Mark, XLogo } from "@/components/brand";
import { Reveal } from "@/components/reveal";
import { SigninScene } from "@/components/signin-scene";
import { hasXCredentials } from "@/lib/config";

function SignInButton({ className = "", label = "Sign in with X" }: { className?: string; label?: string }) {
  return (
    <a
      href="/api/auth/x/login"
      className={`inline-flex h-12 items-center justify-center gap-2.5 rounded-full bg-foreground px-7 text-[15px] font-semibold text-background shadow-[0_8px_24px_-10px_rgba(0,0,0,0.5)] transition-transform hover:-translate-y-px ${hasXCredentials() ? "" : "pointer-events-none opacity-40"} ${className}`}
    >
      <XLogo className="size-4" />
      {label}
    </a>
  );
}

const NAV = [
  { href: "#discovery", label: "Lead discovery" },
  { href: "#signals", label: "Signals" },
  { href: "#competitors", label: "Competitors" },
  { href: "#outreach", label: "Enrich & send" },
  { href: "#faq", label: "FAQ" },
];

/** The public homepage for signed-out visitors. Signed-in users never see it ("/" is their Posts page). */
export function Landing() {
  return (
    <div className="min-h-screen overflow-x-hidden scroll-smooth bg-card">
      <noscript>
        <style>{".rv [data-rv],.rv [data-pop],.rv [data-done]{opacity:1;transform:none}.rv [data-bar]{transform:none}.rv [data-pending]{display:none}"}</style>
      </noscript>
      <header className="sticky top-0 z-20 border-b border-transparent bg-card/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1120px] items-center justify-between gap-6 px-5 py-4 sm:px-8">
          <Mark />
          <nav className="hidden items-center gap-1 text-sm text-muted-foreground md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-full px-3 py-1.5 hover:bg-muted hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <a href="/login" className="hidden rounded-full px-3 py-1.5 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground sm:block">
              Sign in
            </a>
            <a
              href="/api/auth/x/login"
              className="inline-flex h-9 items-center gap-2 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background hover:opacity-90"
            >
              Get started
            </a>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="mx-auto max-w-[800px] px-5 pt-12 text-center sm:pt-16">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-xs font-medium text-muted-foreground">
          <Target className="size-3.5" />
          The lead tool for founders and sales teams on X
        </span>
        <h1 className="mt-5 text-[40px] leading-[1.02] font-semibold tracking-[-0.03em] text-balance sm:text-[64px]">Find customers in your X posts</h1>
        <p className="mx-auto mt-5 max-w-[580px] text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          See everyone who engages with you and your competitors, which of them fit your ideal customer, and the best way to reach them.
        </p>
        <div className="mt-8 flex justify-center">
          <SignInButton />
        </div>
      </section>

      <section className="mx-auto mt-14 max-w-[1120px] px-3 sm:mt-16 sm:px-8">
        <div className="relative overflow-hidden rounded-[28px] bg-[#15163a] px-3 pt-8 pb-0 sm:px-14 sm:pt-14">
          <SigninScene className="absolute inset-0 size-full object-cover object-[50%_42%] opacity-90" />
          <div className="relative mx-auto max-w-[720px]">
            <ProductPreview />
          </div>
        </div>
      </section>

      {/* What you get, at a glance */}
      <section className="mx-auto grid max-w-[1120px] grid-cols-2 gap-x-6 gap-y-8 px-5 py-14 sm:px-8 md:grid-cols-4">
        {[
          { icon: Search, title: "Every engager", body: "Likes included, not just replies." },
          { icon: Sparkles, title: "Qualified by AI", body: "Against your ideal customer, with a reason." },
          { icon: Users, title: "Competitor posts", body: "Their audience, sorted for you." },
          { icon: Mail, title: "Ready to reach", body: "Company, email, and a reason to write." },
        ].map(({ icon: Icon, title, body }) => (
          <div key={title}>
            <Icon className="size-5" />
            <h3 className="mt-3 text-[15px] font-semibold tracking-tight">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{body}</p>
          </div>
        ))}
      </section>

      <Feature
        id="discovery"
        eyebrow="Lead discovery"
        title="Every post is a lead list."
        body="Pick a post and we read everyone who liked, replied, reposted or quoted it. Then we check each person against your ideal customer and sort them into Qualified, Maybe and Not a fit, each with a one-line reason you can trust."
        points={["Likes included, which most tools skip", "You see the cost before a scan runs", "New leads stream in while it works"]}
        visual={<QualifyCard />}
      />

      <Feature
        id="signals"
        flip
        eyebrow="Signal selling"
        title="Reach out when they're warm."
        body="A like is a hint. Three likes, a reply and a follow is a buyer raising their hand. We track every signal across all your posts so the most engaged people rise to the top."
        points={["Liked, replied, reposted, quoted and followed you", "Repeat engagers across your posts", "New leads flagged since your last visit"]}
        visual={<SignalsCard />}
      />

      <Feature
        id="competitors"
        eyebrow="Competitor tracking"
        title="Sell to your competitors' audience."
        body="Add the brands and founders you compete with. We read the people engaging with their posts, qualify them the same way, and tag each lead with where we found them."
        points={["AI suggests competitors from your website", "Leads labeled “via @their_handle”", "Their own staff are filtered out"]}
        visual={<CompetitorsCard />}
      />

      <EnrichAndSend />

      {/* How it works */}
      <section className="mx-auto max-w-[1120px] px-5 sm:px-8">
        <div className="grid gap-8 border-t border-border py-14 sm:grid-cols-3">
          {[
            { n: "1", title: "Connect X", body: "Sign in with X. We only read your posts and who engaged with them." },
            { n: "2", title: "Describe your customer", body: "Add your website and we draft your ideal customer for you to edit." },
            { n: "3", title: "Scan a post", body: "Get your qualified leads in minutes, then reach out." },
          ].map((s) => (
            <div key={s.n} className="flex gap-3.5">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-foreground text-[13px] font-semibold text-background tabular-nums">{s.n}</span>
              <div>
                <h3 className="text-[15px] font-semibold tracking-tight">{s.title}</h3>
                <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <Faq />

      <section className="mx-auto max-w-[1120px] px-3 pb-14 sm:px-8">
        <div className="flex flex-col items-center gap-5 rounded-[28px] bg-muted/60 px-6 py-14 text-center">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-balance sm:text-4xl">Your next customer already liked your post.</h2>
          <p className="max-w-md text-[15px] text-muted-foreground">Find out who it was.</p>
          <SignInButton label="Find my leads" />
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

function Feature({
  id,
  eyebrow,
  title,
  body,
  points,
  visual,
  flip = false,
}: {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  points: string[];
  visual: ReactNode;
  flip?: boolean;
}) {
  return (
    <section id={id} className="mx-auto max-w-[1120px] scroll-mt-20 px-5 sm:px-8">
      <div className="grid grid-cols-1 items-center gap-10 border-t border-border py-14 sm:py-20 lg:grid-cols-2 lg:gap-16">
        <div className={`min-w-0 ${flip ? "lg:order-2" : ""}`}>
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{eyebrow}</div>
          <h2 className="mt-3 text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-balance sm:text-[38px]">{title}</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-muted-foreground sm:text-base">{body}</p>
          <ul className="mt-6 space-y-2.5">
            {points.map((p) => (
              <li key={p} className="flex gap-2.5 text-sm">
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                {p}
              </li>
            ))}
          </ul>
        </div>
        <Reveal className={`min-w-0 rounded-[24px] bg-gradient-to-br from-[#eef0ff] via-[#f6f1fb] to-[#fdf1ea] p-4 sm:p-8 ${flip ? "lg:order-1" : ""}`}>{visual}</Reveal>
      </div>
    </section>
  );
}

const seq = (i: number) => ({ "--i": i }) as _C;

/** A thin bar that fills to the score when the preview plays. */
function FitBar({ v, score, i }: { v: keyof typeof VERDICT; score: number; i: number }) {
  return (
    <span className="block h-1 w-16 overflow-hidden rounded-full bg-muted">
      <span data-bar style={{ ...seq(i), width: `${score}%` }} className={`block h-full rounded-full ${VERDICT[v].dot}`} />
    </span>
  );
}

function Panel({ children, className = "", i }: { children: ReactNode; className?: string; i?: number }) {
  return <div {...(i == null ? {} : { "data-rv": true, style: seq(i) })} className={`overflow-hidden rounded-2xl bg-card text-left shadow-[0_20px_50px_-24px_rgba(21,22,58,0.45)] ring-1 ring-black/5 ${className}`}>{children}</div>;
}

function Chip({ kind, i }: { kind: keyof typeof SIGNAL; i?: number }) {
  const S = SIGNAL[kind];
  return (
    <span {...(i == null ? {} : { "data-pop": true, style: seq(i) })} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${S.pill}`}>
      <S.icon className="size-3" />
      {S.label}
    </span>
  );
}

function VerdictPill({ v, score }: { v: keyof typeof VERDICT; score: number }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset ${VERDICT[v].pill}`}>{`${VERDICT[v].label} ${score}`}</span>;
}

/** Lead discovery: one lead, qualified against an ideal customer, with the reasons. */
function QualifyCard() {
  return (
    <div className="space-y-3">
      <Panel className="px-4 py-3" i={0}>
        <div className="flex items-center gap-2 text-[12px] font-medium text-muted-foreground">
          <Target className="size-3.5" />
          Your ideal customer
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[12px]">
          {["B2B SaaS", "10–200 employees", "Head of Growth", "VP Marketing", "Founders"].map((t, j) => (
            <span key={t} data-pop style={seq(0.6 + j * 0.45)} className="rounded-md bg-muted px-2 py-0.5">
              {t}
            </span>
          ))}
        </div>
      </Panel>
      <div data-rv style={seq(1)} className="relative flex items-center justify-center gap-1.5 text-[12px] font-medium text-muted-foreground">
        <span className="relative inline-flex size-3.5">
          <Loader2 data-pending data-spin className="absolute inset-0 size-3.5" />
          <Check data-done style={seq(3)} className="absolute inset-0 size-3.5 text-emerald-600" />
        </span>
        <span>
          Checked{" "}
          <span data-count style={seq(1)} className="tabular-nums">
            460
          </span>{" "}
          people against your ideal customer
        </span>
      </div>
      <Panel className="px-4 py-4" i={3}>
        <div className="flex items-start gap-3">
          <Photo src="/landing/hannah.jpg" size={44} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 text-[14px] leading-tight">
                <div className="truncate">
                  <span className="font-semibold">Hannah Weiss</span>
                  <span className="text-muted-foreground"> @hannahweiss</span>
                </div>
                <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">VP Marketing at Fieldnote · 85 employees</div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <VerdictPill v="qualified" score={91} />
                <FitBar v="qualified" score={91} i={3} />
              </div>
            </div>
            <div className="mt-2 flex gap-1">
              <Chip kind="like" i={4} />
              <Chip kind="repost" i={4.4} />
            </div>
          </div>
        </div>
        <div data-rv style={seq(5)} className="mt-3 rounded-xl bg-emerald-50/70 px-3 py-2.5 text-[12.5px] ring-1 ring-emerald-600/10 ring-inset">
          <div className="flex items-center gap-1.5 font-medium text-emerald-900">
            <Sparkles className="size-3.5" />
            Why she&apos;s qualified
          </div>
          <ul className="mt-1.5 space-y-1 text-emerald-950/80">
            {["Runs marketing at a B2B SaaS in your size range", "Bio says they're “scaling outbound in 2027”", "Liked and reposted your post about activation"].map((r, k) => (
              <li key={r} data-rv style={seq(6 + k * 0.8)} className="flex gap-1.5">
                <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
                {r}
              </li>
            ))}
          </ul>
        </div>
      </Panel>
    </div>
  );
}

/** Signals: the most engaged people across all posts. */
function SignalsCard() {
  const rows: { photo: string; name: string; role: string; signals: (keyof typeof SIGNAL | "follow")[]; note: string; isNew?: boolean }[] = [
    { photo: "/landing/marcus.jpg", name: "Marcus Bell", role: "Head of Sales, Arcline", signals: ["like", "reply", "follow"], note: "Engaged with 4 of your posts", isNew: true },
    { photo: "/landing/elena.jpg", name: "Elena Park", role: "Founder, Tidepool", signals: ["like", "quote"], note: "Engaged with 3 of your posts" },
    { photo: "/landing/claire.jpg", name: "Claire Dubois", role: "CMO, Northbeam Labs", signals: ["follow"], note: "Followed you yesterday", isNew: true },
  ];
  return (
    <Panel>
      <div className="flex items-center gap-1.5 border-b border-border px-4 py-2.5 text-[12px]">
        <span data-on style={seq(5)} className="rounded-full bg-foreground px-2.5 py-1 font-medium text-background">
          Most engaged
        </span>
        <span data-off style={seq(5)} className="rounded-full px-2.5 py-1 font-medium text-muted-foreground">
          Newest
        </span>
        <span data-pop data-ping style={seq(4)} className="ml-auto inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-700 ring-1 ring-sky-200 ring-inset">
          <Zap className="size-3" />
          <span data-count style={seq(4)} className="tabular-nums">
            2 new
          </span>
        </span>
      </div>
      <ul className="divide-y divide-border">
        {rows.map((r, i) => (
          <li key={r.name} data-rv style={seq(i + 1)} className="flex gap-3 px-4 py-3">
            <Photo src={r.photo} size={40} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 text-[13.5px] leading-tight">
                <span className="truncate font-semibold">{r.name}</span>
                {r.isNew && (
                  <span data-pop data-ping style={seq(i + 1.8)} className="rounded-full bg-sky-500 px-1.5 py-px text-[10px] font-semibold text-sky-500">
                    <span className="text-white">New</span>
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{r.role}</div>
              <div className="mt-2 flex flex-wrap items-center gap-1">
                {r.signals.map((s, j) =>
                  s === "follow" ? (
                    <span key={s} data-pop style={seq(i + 1.4 + j * 0.4)} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">
                      <UserPlus className="size-3" />
                      Followed you
                    </span>
                  ) : (
                    <Chip key={s} kind={s} i={i + 1.4 + j * 0.4} />
                  ),
                )}
                <span data-rv style={seq(i + 2.4)} className="ml-1 text-[12px] text-muted-foreground">
                  {r.note}
                </span>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** Competitors: tracked accounts and a lead found on one of their posts. */
function CompetitorsCard() {
  return (
    <div className="space-y-3">
      <Panel className="px-4 py-3" i={0}>
        <div className="text-[12px] font-medium text-muted-foreground">Tracking</div>
        <div className="mt-2 flex flex-wrap gap-2">
          {[
            { photo: "/landing/dev.jpg", handle: "@danielbrooks", label: "Founder" },
            { photo: "/landing/ruth.jpg", handle: "@ruthsanders", label: "CEO" },
          ].map((c, j) => (
            <span key={c.handle} data-pop style={seq(0.6 + j * 0.45)} className="inline-flex items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-[12.5px]">
              <Photo src={c.photo} size={22} />
              <span className="font-medium">{c.handle}</span>
              <span className="text-muted-foreground">{c.label}</span>
            </span>
          ))}
          <span data-pop style={seq(1.5)} className="inline-flex items-center gap-2 rounded-full bg-muted py-1 pr-3 pl-1 text-[12.5px]">
            <span className="flex size-[22px] items-center justify-center rounded-full bg-foreground text-background">
              <Building2 className="size-3" />
            </span>
            <span className="font-medium">@pipelinehq</span>
            <span className="text-muted-foreground">Brand</span>
          </span>
        </div>
      </Panel>
      <Panel>
        {[
          { photo: "/landing/nora.jpg", name: "Nora Lindgren", role: "RevOps Lead, Quillstack", via: "@pipelinehq", kind: "reply" as const, v: "qualified" as const, score: 89 },
          { photo: "/landing/lena.jpg", name: "Lena Fischer", role: "Founder, Brightpath", via: "@danielbrooks", kind: "like" as const, v: "qualified" as const, score: 84 },
        ].map((l, i) => (
          <div key={l.name} data-rv style={seq(i + 2)} className={`flex gap-3 px-4 py-3 ${i ? "border-t border-border" : ""}`}>
            <Photo src={l.photo} size={40} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-[13.5px] leading-tight">
                  <div className="truncate font-semibold">{l.name}</div>
                  <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">{l.role}</div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <VerdictPill v={l.v} score={l.score} />
                  <FitBar v={l.v} score={l.score} i={i + 2} />
                </div>
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <Chip kind={l.kind} i={i + 2.6} />
                <span data-pop style={seq(i + 3)} className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <AtSign className="size-3" />
                  via {l.via}
                </span>
              </div>
            </div>
          </div>
        ))}
      </Panel>
    </div>
  );
}

/** Enrich and send: its own full-width section so it stands out. */
function EnrichAndSend() {
  const steps = [
    { k: "Website", v: "loopwise.io, from their bio" },
    { k: "Company", v: "Loopwise · B2B SaaS · ~40 people" },
    { k: "Fit", v: "Matches 3 of your rules · 8.5 / 10" },
    { k: "Email", v: "jordan@loopwise.io" },
  ];
  return (
    <section id="outreach" className="mx-auto max-w-[1120px] scroll-mt-20 px-3 py-6 sm:px-8 sm:py-10">
      <div className="relative overflow-hidden rounded-[28px] bg-[#15163a] px-5 py-12 text-white sm:px-12 sm:py-16">
        <div className="pointer-events-none absolute -top-40 -right-32 size-[480px] rounded-full bg-[#e48d7c]/25 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-48 -left-24 size-[420px] rounded-full bg-[#6d4a88]/40 blur-3xl" />
        <div className="relative max-w-[620px]">
          <div className="text-xs font-semibold tracking-wide text-white/60 uppercase">Enrich and send</div>
          <h2 className="mt-3 text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] text-balance sm:text-[42px]">Enrich a lead. Then start the conversation.</h2>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70 sm:text-base">
            One click finds their company, sizes them up against your rules and looks up a work email. Then reply on X, send a DM or email them, opening with the post they engaged with.
          </p>
        </div>

        <Reveal className="relative mt-10 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.1fr)] lg:items-center">
          {/* 1. Enrich */}
          <div data-rv style={seq(0)} className="min-w-0 rounded-2xl bg-card p-4 text-foreground shadow-[0_30px_60px_-30px_rgba(0,0,0,0.7)] sm:p-5">
            <div className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
              <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-[11px] text-background">1</span>
              Enrich
            </div>
            <div className="mt-3 flex items-center gap-3">
              <Photo src="/landing/jordan.jpg" size={44} />
              <div className="min-w-0 flex-1 text-[14px] leading-tight">
                <div className="truncate font-semibold">Jordan Reyes</div>
                <div className="mt-0.5 truncate text-[12.5px] text-muted-foreground">@jordanreyes · Head of Growth</div>
              </div>
              <VerdictPill v="qualified" score={94} />
            </div>
            <ul className="mt-4 space-y-2">
              {steps.map((st, i) => (
                <li key={st.k} data-rv style={seq(i * 2 + 1)} className="flex items-start gap-3 rounded-xl bg-muted/60 px-3 py-2.5 text-[13px] sm:items-center">
                  <span className="relative mt-px inline-flex size-4 shrink-0 sm:mt-0">
                    <Loader2 data-pending data-spin style={seq(i * 2 + 2)} className="absolute inset-0 size-4 text-muted-foreground" />
                    <Check data-done style={seq(i * 2 + 2)} className="absolute inset-0 size-4 text-emerald-600" />
                  </span>
                  <span className="w-16 shrink-0 text-muted-foreground">{st.k}</span>
                  <span className={`min-w-0 leading-snug font-medium sm:truncate ${st.k === "Email" ? "text-emerald-700" : ""}`}>{st.v}</span>
                </li>
              ))}
            </ul>
          </div>

          <div data-rv style={seq(9)} className="hidden justify-center lg:flex">
            <span className="flex size-10 items-center justify-center rounded-full bg-white/10 ring-1 ring-white/20">
              <ArrowRight className="size-4" />
            </span>
          </div>

          {/* 2. Send */}
          <div data-rv style={seq(10)} className="min-w-0 rounded-2xl bg-card p-4 text-foreground shadow-[0_30px_60px_-30px_rgba(0,0,0,0.7)] sm:p-5">
            <div className="flex items-center gap-2 text-[12px] font-semibold tracking-wide text-muted-foreground uppercase">
              <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-[11px] text-background">2</span>
              Send
            </div>
            <div className="mt-3 inline-flex rounded-full bg-muted p-0.5 text-[12.5px] font-medium">
              <span data-off="tab" style={seq(11)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-muted-foreground">
                <XLogo className="size-3" />
                Reply
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-muted-foreground">
                <MessageCircle className="size-3.5" />
                DM
              </span>
              <span data-on="tab" style={seq(11)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1">
                <Mail className="size-3.5" />
                Email
              </span>
            </div>
            <div className="mt-3 overflow-hidden rounded-xl ring-1 ring-border">
              <div className="flex gap-2 border-b border-border px-3 py-2 text-[12.5px]">
                <span className="text-muted-foreground">To</span>
                <span className="font-medium">jordan@loopwise.io</span>
              </div>
              <div className="flex gap-2 border-b border-border px-3 py-2 text-[12.5px]">
                <span className="text-muted-foreground">Subject</span>
                <span className="font-medium">Your question about pricing</span>
              </div>
              <div className="px-3 py-3 text-[13px] leading-relaxed">
                <div data-rv style={seq(12)} className="mb-2.5 flex items-start gap-1.5 rounded-lg bg-sky-50 px-2.5 py-1.5 text-[12px] text-sky-800 ring-1 ring-sky-200 ring-inset">
                  <MessageCircle className="mt-0.5 size-3.5 shrink-0" />
                  <span className="sm:truncate">They replied: “How are you pricing this? We&apos;re looking at options for Q1.”</span>
                </div>
                <p data-rv style={seq(13)}>
                  Hi Jordan, saw your question on my onboarding post. Happy to walk you through pricing. Got 15 minutes this week?
                </p>
              </div>
            </div>
            <div data-rv style={seq(14)} className="mt-3 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                <Download className="size-3.5" />
                Or export your list to CSV
              </span>
              <span data-ping style={seq(15)} className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-foreground px-4 py-2 text-[13px] font-semibold whitespace-nowrap text-background">
                Open in mail
                <ArrowRight className="size-3.5" />
              </span>
            </div>
          </div>
        </Reveal>

        <div className="relative mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/70">
          {["Company and work email lookup", "Reply, DM or email in one click", "CSV export for your CRM", "Ask for leads in Claude, ChatGPT and Cursor"].map((t) => (
            <span key={t} className="inline-flex items-center gap-1.5">
              <Check className="size-3.5 text-emerald-400" />
              {t}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}

const FAQS: { q: string; a: string }[] = [
  {
    q: "What does Engagement Intel do?",
    a: "It finds the people engaging with your X posts, picks out the ones who match your ideal customer, finds their email, and preps them for outreach by reply, DM or email.",
  },
  {
    q: "Which signals count?",
    a: "Likes, replies, reposts, quotes and new follows. We also track repeat engagers across your posts, so the people who keep showing up rise to the top.",
  },
  {
    q: "Is it free?",
    a: "New accounts get free credit to try it. Every scan shows its cost before it runs, so nothing is spent without you seeing it first.",
  },
  {
    q: "Is my X account safe?",
    a: "You sign in with X's official sign-in. We only read your posts and their public engagement. We never post, like, follow or DM from your account, and you can revoke access any time in your X settings.",
  },
  {
    q: "How does qualification work?",
    a: "Add your website and AI drafts your ideal customer, which you can edit. Each person's profile is then scored against it and sorted into Qualified, Maybe or Not a fit, with a short reason you can check. You can correct any verdict.",
  },
  {
    q: "Can I get their email?",
    a: "Yes. Enrich a lead and we find their company and look up a work email when one is available. Then reply on X, send a DM or email them, or export the list to CSV.",
  },
  {
    q: "Can I find leads on my competitors' posts?",
    a: "Yes. Add competitor brands and founders (AI can suggest them from your website) and we find and qualify the people engaging with their posts, labeled with where we found them.",
  },
  {
    q: "Who is it for?",
    a: "Founders, sales and growth teams, and anyone who posts on X and wants more customers from it.",
  },
  {
    q: "Does it work with Claude, ChatGPT or Cursor?",
    a: "Yes. Connect it as an MCP server and ask for your best leads, or about a specific person, right from your AI assistant.",
  },
];

function Faq() {
  return (
    <section id="faq" className="mx-auto max-w-[1120px] scroll-mt-20 px-5 sm:px-8">
      <div className="grid gap-8 border-t border-border py-14 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] lg:gap-16">
        <div>
          <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">FAQ</div>
          <h2 className="mt-3 text-[30px] leading-[1.1] font-semibold tracking-[-0.02em] sm:text-[38px]">Questions, answered.</h2>
        </div>
        <div className="divide-y divide-border border-y border-border">
          {FAQS.map((f, i) => (
            <details key={f.q} className="group" open={i === 0}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-4 text-[15px] font-medium [&::-webkit-details-marker]:hidden">
                {f.q}
                <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <p className="-mt-1 pr-8 pb-5 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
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
    <Reveal className="overflow-hidden rounded-t-2xl bg-card text-left shadow-[0_30px_80px_-20px_rgba(0,0,0,0.6)] ring-1 ring-black/5">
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
                <span data-count>{n}</span>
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
            <span data-count style={seq(i * 0.5)} className="font-normal text-muted-foreground tabular-nums">
              {n}
            </span>
          </span>
        ))}
        <span className="ml-auto hidden shrink-0 text-muted-foreground sm:block">
          <span data-count className="tabular-nums">
            460
          </span>{" "}
          people engaged
        </span>
      </div>

      {/* Leads */}
      <ul className="divide-y divide-border">
        {LEADS.map((l, i) => {
          const v = VERDICT[l.verdict];
          return (
            <li key={l.handle} data-rv style={seq(i + 1)} className="flex gap-3 px-5 py-3.5">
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
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-medium ring-1 ring-inset ${v.pill}`}>
                      {v.label} {l.score}
                    </span>
                    <FitBar v={l.verdict} score={l.score} i={i + 1} />
                  </div>
                </div>
                {l.reply && <p data-rv style={seq(i + 1.6)} className="mt-2 rounded-lg bg-muted/70 px-3 py-1.5 text-[13px] leading-snug">{l.reply}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                  {l.signals.map((s, j) => {
                    const S = SIGNAL[s];
                    return (
                      <span key={s} data-pop style={seq(i + 1.5 + j * 0.4)} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[11px] font-medium ring-1 ring-inset ${S.pill}`}>
                        <S.icon className="size-3" />
                        {S.label}
                      </span>
                    );
                  })}
                  <span data-rv style={seq(i + 2.2)} className="flex min-w-0 items-start gap-1 text-[12.5px] leading-snug text-foreground/75">
                    <Sparkles className="mt-[3px] size-3 shrink-0 text-muted-foreground" />
                    {l.reason}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </Reveal>
  );
}
