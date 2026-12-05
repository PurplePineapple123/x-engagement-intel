import { Activity, Check, ChevronDown, Crosshair, Download, Globe, Loader2, Mail, MessageCircle, Send, Sparkles, Star } from "lucide-react";
import type { ReactNode } from "react";
import { Avatar } from "@/components/avatar";
import { XLogo } from "@/components/brand";
import { cn } from "@/lib/utils";
import { COMPETITORS, FAQS, LEADS } from "./data";
import { BrandMark, brandVars, IconTile, SoftStage, Stage, Wordmark, type BrandName } from "./brand";
import { Hero } from "./hero-demo";
import { Frame, SignalIcons, VerdictPill } from "./parts";

const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#signals", label: "Signals" },
  { href: "#competitors", label: "Competitors" },
  { href: "#outreach", label: "Outreach" },
  { href: "#faq", label: "FAQ" },
];

function Primary({ children, size = "md", white, className }: { children: ReactNode; size?: "sm" | "md"; white?: boolean; className?: string }) {
  return (
    <a
      href="/login"
      className={cn(
        "inline-flex items-center gap-2 rounded-lg font-medium transition-colors",
        white ? "bg-white text-foreground hover:bg-white/90" : "bg-primary text-primary-foreground hover:bg-primary/90",
        size === "sm" ? "h-8 px-3 text-[13px]" : "h-11 px-5 text-[15px]",
        className,
      )}
    >
      <XLogo className={size === "sm" ? "size-3.5" : "size-4"} />
      {children}
    </a>
  );
}

function Secondary({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} className="inline-flex h-11 items-center rounded-lg border border-border bg-card px-5 text-[15px] font-medium transition-colors hover:bg-muted/60">
      {children}
    </a>
  );
}

/**
 * Public homepage, built from the dashboard's own patterns: the same top bar, Inter, hairline
 * borders, grid tables, verdict pills, quiet X-style signal icons and one black primary per area.
 */
export function Site({ brand = "blue" }: { brand?: BrandName }) {
  return (
    <div className="min-h-screen overflow-x-hidden bg-background" style={brandVars(brand)}>
      <header className="sticky top-0 z-30 border-b border-border bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1200px] items-center gap-6 px-4 sm:px-8">
          <a href="/site">
            <Wordmark />
          </a>
          <nav className="hidden items-center gap-0.5 text-[13px] text-muted-foreground md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="rounded-md px-2.5 py-1.5 hover:bg-muted hover:text-foreground">
                {n.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <a href="/login" className="hidden h-8 items-center rounded-lg border border-border bg-card px-3 text-[13px] font-medium hover:bg-muted/60 sm:inline-flex">
              Sign in
            </a>
            <Primary size="sm">Get started</Primary>
          </div>
        </div>
      </header>

      <Hero
        cta={
          <>
            <Primary>Sign in with X</Primary>
            <Secondary href="#how">How it works</Secondary>
          </>
        }
      />

      <div className="mx-auto max-w-[1200px] px-4 sm:px-8">
        <p className="mt-3 text-center text-xs text-muted-foreground">Sample data. Your dashboard looks exactly like this, with your posts and your people.</p>
      </div>

      <Section
        id="how"
        icon={<Sparkles />}
        title="Every post is a lead list"
        body="Pick a post and we read everyone who liked, replied, reposted or quoted it, plus who followed you. Each person is checked against your ideal customer and sorted into Qualified, Maybe or Not a fit, with a one-line reason."
        points={["Likes included, which most tools skip", "You see the cost before a scan runs", "Leads stream in while it works"]}
      >
        <QualifyView />
      </Section>

      <Section
        id="signals"
        icon={<Activity />}
        dark
        title="See everything they did"
        body="A like is a hint. Three likes, a reply and a follow is someone raising their hand. Every signal across all your posts lands on one row, and you filter the list the same way you would in any sales tool."
        points={["Liked, replied, reposted, quoted and followed you", "Repeat engagers across your posts", "New leads marked since your last visit"]}
      >
        <SignalsView />
      </Section>

      <Section
        id="competitors"
        icon={<Crosshair />}
        title="Sell to your competitors' audience"
        body="Add the brands and founders you compete with. We read the people engaging with their posts, qualify them the same way, and tag each lead with where we found them."
        points={["AI suggests competitors from your website", "Leads labelled via @their_handle", "Watch their new followers daily"]}
      >
        <CompetitorsView />
      </Section>

      <Section
        id="outreach"
        icon={<Send />}
        flip
        title="Reach out from the same list"
        body="Select the people worth talking to and enrich them in one go. We find their company, LinkedIn and a work email when one exists. Then reply on X, send a DM or an email, or export a CSV."
        points={["Nothing is ever sent for you", "Import-ready CSV, people with email first", "Ask Claude, ChatGPT or Cursor about your leads"]}
      >
        <OutreachView />
      </Section>

      <section className="mx-auto max-w-[1200px] px-4 sm:px-8">
        <div className="border-t border-border py-14 sm:py-16">
          <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[34px]">Set up in three minutes</h2>
          <div className="mt-8 overflow-hidden rounded-lg border border-border bg-card">
            {[
              { title: "Sign in with X", body: "Official X sign-in. We only read your posts and who engaged with them." },
              { title: "Describe your customer", body: "Add your website and AI drafts your ideal customer for you to edit." },
              { title: "Check a post", body: "Pick a post, see the cost, and watch the qualified leads come in." },
            ].map((s, i) => (
              <div key={s.title} className="grid grid-cols-[44px_1fr] items-start border-b border-border/70 last:border-b-0 sm:grid-cols-[56px_240px_1fr] sm:items-center">
                <div className="grid place-items-center self-stretch border-r border-border/50 py-4">
                  <span className="grid size-6 place-items-center rounded-md bg-[var(--brand)] text-[12px] font-semibold text-white tabular-nums">{i + 1}</span>
                </div>
                <div className="px-4 pt-4 text-[15px] font-medium sm:py-4">{s.title}</div>
                <div className="col-start-2 px-4 pt-1 pb-4 text-sm text-muted-foreground sm:col-start-auto sm:border-l sm:border-border/50 sm:py-4">{s.body}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-[1200px] scroll-mt-16 px-4 sm:px-8">
        <div className="grid gap-8 border-t border-border py-14 sm:py-16 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
          <h2 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] sm:text-[34px]">Questions</h2>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            {FAQS.map((f, i) => (
              <details key={f.q} open={i === 0} className="group border-b border-border last:border-b-0">
                <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3.5 text-[14px] font-medium hover:bg-muted/40 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                </summary>
                <p className="px-4 pb-4 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-[1200px] px-4 pb-16 sm:px-8">
        <Stage glow="right" className="px-6 py-10 sm:px-12 sm:py-14">
          <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <h2 className="text-[30px] leading-[1.08] font-semibold tracking-[-0.025em] text-balance text-white sm:text-[40px]">Your next customer already liked your post.</h2>
              <p className="mt-3 text-[15px] text-white/70">Find out who it was. New accounts start with free credit.</p>
              <Primary white className="mt-7">
                Find my leads
              </Primary>
            </div>
            <Frame className="border-white/10">
              {[LEADS[0], LEADS[1], LEADS[2]].map((r) => (
                <div key={r.id} className="flex items-center gap-2.5 border-b border-border/70 px-3.5 py-3 text-[13px] last:border-b-0">
                  <span className="relative shrink-0">
                    <Avatar src={r.photo ?? null} name={r.username} size={32} />
                    <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[var(--brand)] ring-2 ring-white" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.name}</div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <SignalIcons signals={r.signals} />
                      <span className="truncate">{r.role}</span>
                    </div>
                  </div>
                  <VerdictPill v={r.verdict} score={r.score} />
                </div>
              ))}
            </Frame>
          </div>
        </Stage>
      </section>

      <footer className="border-t border-border bg-white">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-4 px-4 py-6 text-xs text-muted-foreground sm:px-8">
          <BrandMark size={20} />
          <span>© {new Date().getFullYear()} Engagement Intel</span>
          <a href="/privacy" className="hover:text-foreground">
            Privacy
          </a>
          <a href="/terms" className="hover:text-foreground">
            Terms
          </a>
          <a href="/login" className="ml-auto hover:text-foreground">
            Sign in
          </a>
        </div>
      </footer>
    </div>
  );
}

function Section({ id, icon, title, body, points, flip, dark, children }: { id: string; icon: ReactNode; title: string; body: string; points: string[]; flip?: boolean; dark?: boolean; children: ReactNode }) {
  const copy = (
    <div className={cn("min-w-0", flip && "lg:order-2")}>
      <IconTile dark={dark}>{icon}</IconTile>
      <h2 className={cn("mt-5 text-[28px] leading-[1.1] font-semibold tracking-[-0.02em] text-balance sm:text-[34px]", dark && "text-white")}>{title}</h2>
      <p className={cn("mt-4 text-[15px] leading-relaxed", dark ? "text-white/70" : "text-muted-foreground")}>{body}</p>
      <ul className="mt-6 space-y-2">
        {points.map((p) => (
          <li key={p} className={cn("flex gap-2.5 text-sm", dark && "text-white/90")}>
            <Check className={cn("mt-0.5 size-4 shrink-0", dark ? "text-[var(--brand-glow)]" : "text-[var(--brand)]")} strokeWidth={2.5} />
            {p}
          </li>
        ))}
      </ul>
    </div>
  );
  const cols = cn("grid items-center gap-10 lg:gap-14", flip ? "lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]" : "lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]");
  if (dark)
    return (
      <section id={id} className="mx-auto max-w-[1320px] scroll-mt-16 px-2 py-6 sm:px-6">
        <Stage glow="right" className="px-5 py-12 sm:px-14 sm:py-16">
          <div className={cols}>
            {copy}
            <div className="min-w-0">{children}</div>
          </div>
        </Stage>
      </section>
    );
  return (
    <section id={id} className="mx-auto max-w-[1200px] scroll-mt-16 px-4 sm:px-8">
      <div className={cn(cols, "border-t border-border py-14 sm:py-16", id === "how" && "mt-14")}>
        {copy}
        <SoftStage className="min-w-0">{children}</SoftStage>
      </div>
    </section>
  );
}

/* ---------- Product views for each section ---------- */

function QualifyView() {
  const rows = [LEADS[0], LEADS[3], LEADS[5]];
  return (
    <Frame>
      <div className="border-b border-border bg-[#fafbfc] px-4 py-3">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <Star className="size-4 text-muted-foreground" /> Your ideal customer
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-foreground/75">
          Founders and growth leaders at B2B SaaS companies with 10 to 200 people, who own activation or onboarding.
        </p>
      </div>
      {rows.map((r) => (
        <div key={r.id} className="flex gap-3 border-b border-border/70 px-4 py-3 last:border-b-0">
          <Avatar src={r.photo ?? null} name={r.username} size={32} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 text-[13px]">
                <div className="truncate font-medium">{r.name}</div>
                <div className="truncate text-xs text-muted-foreground">{r.role}</div>
              </div>
              <VerdictPill v={r.verdict} score={r.score} />
            </div>
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-violet-50/70 px-2.5 py-1.5 text-xs leading-relaxed text-violet-950/75">
              <Sparkles className="mt-0.5 size-3 shrink-0 text-violet-500" />
              <span>{r.reason}</span>
            </p>
          </div>
        </div>
      ))}
    </Frame>
  );
}

function CheckRow({ label, count, on, dot }: { label: string; count: number; on?: boolean; dot?: string }) {
  return (
    <div className="flex items-center gap-2 py-1 text-[13px]">
      <span className={cn("grid size-3.5 shrink-0 place-items-center rounded-[3px] border", on ? "border-foreground bg-foreground text-white" : "border-zinc-400")}>
        {on && <Check className="size-2.5" strokeWidth={3.5} />}
      </span>
      {dot && <span className={cn("size-1.5 rounded-full", dot)} />}
      <span className="truncate">{label}</span>
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">{count}</span>
    </div>
  );
}

function SignalsView() {
  const rows = [LEADS[0], LEADS[2], LEADS[1], LEADS[3]];
  return (
    <Frame className="flex">
      <div className="hidden w-[210px] shrink-0 border-r border-border bg-white sm:block">
        <div className="border-b border-border px-3.5 py-3">
          <div className="mb-1.5 flex items-center gap-2 text-[13px] font-medium">
            <Star className="size-4 text-muted-foreground" /> Fit
          </div>
          <CheckRow label="Qualified" count={9} on dot="bg-emerald-500" />
          <CheckRow label="Maybe" count={14} dot="bg-amber-400" />
          <CheckRow label="Not a fit" count={23} dot="bg-zinc-400" />
        </div>
        <div className="px-3.5 py-3">
          <div className="mb-1.5 flex items-center gap-2 text-[13px] font-medium">
            <Activity className="size-4 text-muted-foreground" /> Signal
          </div>
          <CheckRow label="Replied" count={7} on />
          <CheckRow label="Quoted" count={2} />
          <CheckRow label="Reposted" count={5} />
          <CheckRow label="Liked" count={38} />
          <CheckRow label="Followed you" count={9} />
          <CheckRow label="Engaged on 2+ posts" count={6} />
        </div>
      </div>
      <div className="min-w-0 flex-1 bg-card">
        <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
          <span className="inline-flex h-6 items-center gap-1 rounded-md bg-foreground px-2 text-xs font-medium text-background">
            Qualified <span className="opacity-60">×</span>
          </span>
          <span className="inline-flex h-6 items-center gap-1 rounded-md bg-foreground px-2 text-xs font-medium text-background">
            Replied <span className="opacity-60">×</span>
          </span>
          <span className="ml-auto text-xs whitespace-nowrap text-muted-foreground">Clear all</span>
        </div>
        {rows.map((r) => (
          <div key={r.id} className="flex gap-2.5 border-b border-border/70 px-3 py-2.5 last:border-b-0">
            <span className="relative shrink-0">
              <Avatar src={r.photo ?? null} name={r.username} size={30} />
              {r.isNew && <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full bg-[var(--brand)] ring-2 ring-white" />}
            </span>
            <div className="min-w-0 flex-1 text-[13px]">
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate font-medium">{r.name}</span>
                <span className="hidden truncate text-xs text-muted-foreground sm:inline">{r.role}</span>
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                <SignalIcons signals={r.signals} />
                {r.posts && r.posts > 1 && <span className="inline-flex h-[18px] items-center rounded bg-muted px-1.5 text-[11px] font-medium whitespace-nowrap text-foreground/65">{r.posts} posts</span>}
              </div>
              {r.wrote ? (
                <p className="mt-1 line-clamp-1 border-l-2 border-border pl-2 leading-snug text-foreground/85">{r.wrote}</p>
              ) : (
                <p className="mt-1 line-clamp-1 text-xs text-muted-foreground">{r.reason}</p>
              )}
            </div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function CompetitorsView() {
  const leads = [
    { ...LEADS[2], name: "Mark Jensen", username: "markjensen", photo: "/landing/marcus.jpg", role: "Head of Product · Tallyfold", via: "onboardly", wrote: "We switched off our old checklist tool last month. Still looking.", score: 90 },
    { ...LEADS[1], name: "Anna Schmidt", username: "annaschmidt", photo: "/landing/nora.jpg", role: "Founder · Ledgerline", via: "sarahships", signals: ["reply", "like"] as const, score: 85 },
  ];
  return (
    <div className="space-y-3">
      <Frame>
        <div className="hidden grid-cols-[minmax(0,1.6fr)_70px_80px_90px] border-b border-border bg-[#fafbfc] text-[11px] font-medium tracking-wide text-muted-foreground uppercase sm:grid">
          <div className="px-3 py-2">Account</div>
          <div className="border-l border-border/60 px-3 py-2">Posts</div>
          <div className="border-l border-border/60 px-3 py-2">People</div>
          <div className="border-l border-border/60 px-3 py-2">Qualified</div>
        </div>
        {COMPETITORS.map((c) => (
          <div key={c.handle} className="grid grid-cols-[minmax(0,1fr)_auto] items-center border-b border-border/70 text-[13px] last:border-b-0 sm:grid-cols-[minmax(0,1.6fr)_70px_80px_90px]">
            <div className="flex min-w-0 items-center gap-2.5 px-3 py-2.5">
              <Avatar src={c.photo ?? null} name={c.handle} size={28} />
              <div className="min-w-0">
                <div className="truncate font-medium">{c.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  @{c.handle} · {c.followers}
                </div>
              </div>
            </div>
            <div className="hidden self-stretch border-l border-border/50 px-3 py-2.5 tabular-nums sm:flex sm:items-center">{c.posts}</div>
            <div className="hidden self-stretch border-l border-border/50 px-3 py-2.5 tabular-nums sm:flex sm:items-center">{c.people.toLocaleString()}</div>
            <div className="self-stretch px-3 py-2.5 sm:flex sm:items-center sm:border-l sm:border-border/50">
              <span className="inline-flex items-center gap-1.5 text-emerald-800 tabular-nums">
                <span className="size-1.5 rounded-full bg-emerald-500" />
                {c.qualified}
              </span>
            </div>
          </div>
        ))}
      </Frame>
      <Frame>
        {leads.map((r) => (
          <div key={r.username} className="flex gap-2.5 border-b border-border/70 px-3 py-2.5 text-[13px] last:border-b-0">
            <Avatar src={r.photo ?? null} name={r.username} size={30} />
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-medium">{r.name}</div>
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <SignalIcons signals={[...r.signals]} />
                    <span className="text-violet-700">via @{r.via}</span>
                    <span className="hidden truncate sm:inline">· {r.role}</span>
                  </div>
                </div>
                <VerdictPill v="qualified" score={r.score} />
              </div>
              {r.wrote && <p className="mt-1 line-clamp-1 border-l-2 border-border pl-2 leading-snug text-foreground/85">{r.wrote}</p>}
            </div>
          </div>
        ))}
      </Frame>
    </div>
  );
}

function OutreachView() {
  const rows = [
    { r: LEADS[0], state: "email" as const },
    { r: LEADS[1], state: "running" as const },
    { r: LEADS[2], state: "site" as const },
  ];
  return (
    <div className="relative pb-8">
      <Frame>
        {rows.map(({ r, state }) => (
          <div key={r.id} className="grid grid-cols-[36px_minmax(0,1fr)] items-center border-b border-border/70 bg-[var(--brand-soft)] text-[13px] last:border-b-0 sm:grid-cols-[36px_minmax(0,1fr)_minmax(0,1fr)]">
            <div className="grid place-items-center self-stretch">
              <span className="grid size-3.5 place-items-center rounded-[3px] border border-foreground bg-foreground text-white">
                <Check className="size-2.5" strokeWidth={3.5} />
              </span>
            </div>
            <div className="flex min-w-0 items-center gap-2.5 py-2.5 pr-3">
              <Avatar src={r.photo ?? null} name={r.username} size={30} />
              <div className="min-w-0">
                <div className="truncate font-medium">{r.name}</div>
                <div className="truncate text-xs text-muted-foreground">{r.role}</div>
              </div>
            </div>
            <div className="col-start-2 min-w-0 pr-3 pb-2.5 sm:col-start-auto sm:self-stretch sm:border-l sm:border-border/50 sm:py-2.5 sm:pl-3">
              {state === "email" && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-card px-2.5 text-xs font-medium">
                    <Mail className="size-3 text-muted-foreground" /> {r.email}
                  </span>
                  <span className="inline-flex h-7 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-xs font-medium text-[#0A66C2]">in</span>
                </div>
              )}
              {state === "running" && (
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--brand)]">
                  <Loader2 className="size-3.5 animate-spin" /> Finding email and LinkedIn…
                </span>
              )}
              {state === "site" && (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Globe className="size-3.5" /> {r.site} · company inbox only
                </span>
              )}
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-card px-4 py-3">
          <span className="inline-flex h-8 items-center gap-2 rounded-full bg-foreground px-3.5 text-[13px] font-medium text-background">
            <XLogo className="size-3" /> Reply on X
          </span>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium">
            <MessageCircle className="size-3.5" /> DM
          </span>
          <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium">
            <Mail className="size-3.5" /> Email
          </span>
          <span className="ml-auto hidden text-[11px] text-muted-foreground sm:inline">Opens X or your mail app</span>
        </div>
      </Frame>
      {/* The dashboard's floating selection bar. */}
      <div className="absolute inset-x-0 bottom-0 flex justify-center">
        <div className="flex items-center gap-1 rounded-xl bg-foreground p-1.5 pl-3.5 text-[13px] text-background shadow-xl shadow-black/20">
          <span className="pr-2 font-medium tabular-nums">3 selected</span>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 hover:bg-white/10">
            <Sparkles className="size-3.5" /> Enrich
          </span>
          <span className="inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5">
            <Download className="size-3.5" /> CSV
          </span>
        </div>
      </div>
    </div>
  );
}


