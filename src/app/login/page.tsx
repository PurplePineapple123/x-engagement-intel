import { redirect } from "next/navigation";
import { Heart, Lock, MessageCircle, Repeat2, ShieldCheck, Sparkles, UserPlus } from "lucide-react";
import { env, hasXCredentials } from "@/lib/config";
import { currentUser, safeNext } from "@/lib/session";

const ERRORS: Record<string, string> = {
  not_invited: "This app is invite-only. Ask the person who shared it with you to invite your X handle.",
  blocked: "This account doesn't have access. Ask the person who shared the app with you.",
  credentials: "Sign-in isn't configured yet (X app keys are missing).",
  invalid_state: "The sign-in link expired. Try again.",
  token_exchange_failed: "X didn't complete the sign-in. Try again.",
  access_denied: "You cancelled the sign-in on X.",
};

function XLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function Mark() {
  return (
    <div className="flex items-center gap-2">
      <div className="flex size-7 items-center justify-center rounded-lg bg-foreground text-background">
        <Sparkles className="size-4" />
      </div>
      <span className="text-[15px] font-semibold tracking-tight">Engagement Intel</span>
    </div>
  );
}

export default async function LoginPage(props: PageProps<"/login">) {
  const sp = await props.searchParams;
  const next = safeNext(sp.next);
  if (await currentUser()) redirect(next ?? "/");
  const error = typeof sp.error === "string" ? sp.error : null;
  const handle = typeof sp.handle === "string" ? sp.handle : null;
  const open = env.openSignup();
  const forAiApp = next?.startsWith("/oauth/");

  return (
    <div className="grid min-h-screen bg-card lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      {/* Sign-in side */}
      <div className="flex flex-col px-6 py-6 sm:px-10">
        <Mark />
        <div className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[360px]">
            <h1 className="text-2xl font-semibold tracking-tight">{open ? "Find the buyers in your replies" : "Sign in"}</h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {open
                ? "Connect your X account to see everyone who liked, replied, reposted or followed, scored against your ideal customer."
                : "This workspace is invite-only. Sign in with the X account you were invited with."}
            </p>

            {forAiApp && <div className="mt-5 rounded-lg bg-muted px-3 py-2 text-sm">Sign in to connect an AI app to your leads.</div>}

            {error && (
              <div className="mt-5 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-700">
                {ERRORS[error] ?? error}
                {(error === "not_invited" || error === "blocked") && handle && <div className="mt-1 text-xs">Signed in on X as @{handle}.</div>}
              </div>
            )}

            <a
              href={next ? `/api/auth/x/login?next=${encodeURIComponent(next)}` : "/api/auth/x/login"}
              className={`mt-6 flex h-11 w-full items-center justify-center gap-2.5 rounded-full bg-foreground text-sm font-semibold text-background transition-opacity hover:opacity-90 ${hasXCredentials() ? "" : "pointer-events-none opacity-40"}`}
            >
              <XLogo className="size-4" />
              {open ? "Continue with X" : "Sign in with X"}
            </a>
            {env.devLogin() && (
              <form action="/api/auth/dev" method="post" className="mt-2">
                {next && <input type="hidden" name="next" value={next} />}
                <button className="h-10 w-full rounded-full border border-border text-sm text-muted-foreground hover:text-foreground">
                  Continue as demo user (local only)
                </button>
              </form>
            )}
            {open && <p className="mt-3 text-center text-xs text-muted-foreground">New here? The same button creates your account.</p>}

            <ul className="mt-8 space-y-3 border-t border-border pt-6 text-[13px] text-muted-foreground">
              <li className="flex gap-2.5">
                <ShieldCheck className="mt-0.5 size-4 shrink-0 text-foreground" />
                <span>
                  <span className="font-medium text-foreground">Read-only.</span> We read your posts and their public engagement. We never post,
                  like or DM for you.
                </span>
              </li>
              <li className="flex gap-2.5">
                <Lock className="mt-0.5 size-4 shrink-0 text-foreground" />
                <span>
                  <span className="font-medium text-foreground">Private workspace.</span> Your leads and settings are only visible to you.
                </span>
              </li>
              <li className="flex gap-2.5">
                <XLogo className="mt-0.5 size-4 shrink-0 text-foreground" />
                <span>
                  <span className="font-medium text-foreground">Official X sign-in.</span> You approve access on x.com and can revoke it any time in
                  your X settings.
                </span>
              </li>
            </ul>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">© {new Date().getFullYear()} Engagement Intel</p>
      </div>

      {/* Brand side: stacks under the sign-in on small screens */}
      <div className="relative overflow-hidden border-t border-border bg-[linear-gradient(160deg,oklch(0.97_0.015_250),oklch(0.955_0.02_280))] px-6 py-12 sm:px-10 lg:border-t-0 lg:border-l lg:py-6">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.5] [background-image:radial-gradient(oklch(0.8_0.02_260)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
        />
        <div className="relative mx-auto flex h-full max-w-[520px] flex-col justify-center gap-8">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-card/80 px-2.5 py-1 text-xs font-medium text-muted-foreground ring-1 ring-border ring-inset">
              <span className="size-1.5 rounded-full bg-emerald-500" />
              Built on the official X API
            </div>
            <h2 className="mt-4 text-[28px] leading-tight font-semibold tracking-tight text-balance">Every post you write is a lead list. Now you can read it.</h2>
            <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
              Pick a post and see who engaged, what they do, and whether they fit, with a one-line reason for each.
            </p>
          </div>

          <ExampleCard />

          <div className="grid grid-cols-3 gap-3 text-center">
            {[
              ["All signals", "likes, replies, reposts, quotes, follows"],
              ["AI fit score", "qualified, maybe, not, with reasons"],
              ["Your tools", "export or use in Claude and Cursor"],
            ].map(([t, d]) => (
              <div key={t} className="rounded-xl bg-card/70 px-3 py-3 ring-1 ring-border ring-inset">
                <div className="text-sm font-semibold">{t}</div>
                <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{d}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

const SIGNAL = {
  like: { icon: Heart, label: "Liked", pill: "bg-rose-50 text-rose-700 ring-rose-200" },
  reply: { icon: MessageCircle, label: "Replied", pill: "bg-sky-50 text-sky-700 ring-sky-200" },
  repost: { icon: Repeat2, label: "Reposted", pill: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  follow: { icon: UserPlus, label: "Followed you", pill: "bg-amber-50 text-amber-800 ring-amber-200" },
} as const;

const VERDICT = {
  qualified: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  maybe: "bg-amber-50 text-amber-800 ring-amber-200",
} as const;

const EXAMPLE: { initials: string; tint: string; name: string; title: string; signals: (keyof typeof SIGNAL)[]; verdict: keyof typeof VERDICT; score: number; why: string }[] = [
  {
    initials: "JR",
    tint: "bg-sky-100 text-sky-800",
    name: "Head of Growth",
    title: "B2B SaaS, 40 people",
    signals: ["reply", "follow"],
    verdict: "qualified",
    score: 94,
    why: "Runs outbound at a seed-stage SaaS and asked how you priced it.",
  },
  {
    initials: "AM",
    tint: "bg-violet-100 text-violet-800",
    name: "Founder",
    title: "Agency, 12 people",
    signals: ["like", "repost"],
    verdict: "qualified",
    score: 88,
    why: "Agency founder who reposted to their audience of buyers.",
  },
  {
    initials: "TK",
    tint: "bg-amber-100 text-amber-800",
    name: "Product designer",
    title: "Freelance",
    signals: ["like"],
    verdict: "maybe",
    score: 52,
    why: "Engaged with the topic but no sign of a buying role.",
  },
];

/** An illustrative preview of the leads view, so new users can see what they get before connecting. */
function ExampleCard() {
  return (
    <div className="rounded-2xl bg-card shadow-[0_1px_2px_rgba(0,0,0,0.04),0_12px_32px_-12px_rgba(30,40,90,0.18)] ring-1 ring-border">
      <div className="flex items-center justify-between border-b border-border px-4 py-2.5">
        <div className="text-xs font-medium">Leads from your post</div>
        <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <span className="hidden items-center gap-1 sm:flex">
            <span className="size-1.5 rounded-full bg-emerald-500" />2 qualified
          </span>
          <span className="hidden items-center gap-1 sm:flex">
            <span className="size-1.5 rounded-full bg-amber-400" />1 maybe
          </span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide">Example</span>
        </div>
      </div>
      <ul className="divide-y divide-border">
        {EXAMPLE.map((p) => (
          <li key={p.initials} className="flex gap-3 px-4 py-3">
            <div className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${p.tint}`}>{p.initials}</div>
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 truncate text-[13px]">
                  <span className="font-semibold">{p.name}</span>
                  <span className="text-muted-foreground"> · {p.title}</span>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${VERDICT[p.verdict]}`}>
                  {p.verdict === "qualified" ? "Qualified" : "Maybe"} {p.score}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">{p.why}</p>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {p.signals.map((s) => {
                  const S = SIGNAL[s];
                  return (
                    <span key={s} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium ring-1 ring-inset ${S.pill}`}>
                      <S.icon className="size-2.5" />
                      {S.label}
                    </span>
                  );
                })}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
