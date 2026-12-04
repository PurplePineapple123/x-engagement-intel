import { redirect } from "next/navigation";
import { Lock, MessageCircle, ShieldCheck, Sparkles, UserPlus } from "lucide-react";
import { SigninScene } from "@/components/signin-scene";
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
    <div className="grid min-h-screen bg-card lg:grid-cols-2">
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

      {/* Art side: a full-bleed animated scene, hidden on small screens so sign-in stays first */}
      <div className="relative hidden overflow-hidden bg-[#15163a] lg:block">
        <SigninScene className="absolute inset-0 size-full object-cover" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/55 via-black/15 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-10">
          <div className="mb-2 text-[11px] font-medium tracking-wide text-white/60 uppercase">Example lead</div>
          <LeadToast />
          <p className="mt-6 max-w-md text-[22px] leading-snug font-semibold tracking-tight text-balance text-white">
            Every post you write is a lead list. Now you can read it.
          </p>
          <p className="mt-2 text-sm text-white/70">Likes, replies, reposts, quotes and follows, scored against your ideal customer.</p>
        </div>
      </div>
    </div>
  );
}

/** A floating "lead found" notice over the art, in the app's own pill styles. */
function LeadToast() {
  return (
    <div className="w-full max-w-sm rounded-2xl bg-white/90 p-3 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.5)] ring-1 ring-white/40 backdrop-blur-md">
      <div className="flex items-start gap-3">
        <SampleAvatar className="size-10 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 text-[13px] leading-tight">
              <div className="truncate">
                <span className="font-semibold">Jordan Reyes</span>
                <span className="text-muted-foreground"> @jordanreyes · 2h</span>
              </div>
              <div className="truncate text-[12px] text-muted-foreground">Head of Growth · B2B SaaS, 40 people</div>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 ring-inset">
              Qualified 94
            </span>
          </div>
          <p className="mt-1.5 text-[12px] leading-snug text-foreground/80">Replied asking how you priced it. Runs outbound and is hiring SDRs.</p>
          <div className="mt-1.5 flex gap-1">
            <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 ring-1 ring-sky-200 ring-inset">
              <MessageCircle className="size-2.5" />
              Replied
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 ring-1 ring-amber-200 ring-inset">
              <UserPlus className="size-2.5" />
              Followed you
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** An illustrated, fictional profile photo for the example lead. */
function SampleAvatar({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <defs>
        <linearGradient id="sa-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#d7e7fb" />
          <stop offset="1" stopColor="#9fc0ea" />
        </linearGradient>
        <clipPath id="sa-clip">
          <circle cx="32" cy="32" r="32" />
        </clipPath>
      </defs>
      <g clipPath="url(#sa-clip)">
        <rect width="64" height="64" fill="url(#sa-bg)" />
        <path d="M6 64c2-12 12-18 26-18s24 6 26 18z" fill="#1f2a44" />
        <path d="M26.5 46 32 53.5 37.5 46z" fill="#f3f4f6" />
        <rect x="27.5" y="35" width="9" height="12" rx="3.5" fill="#c98f6b" />
        <circle cx="21.6" cy="29.5" r="2.7" fill="#dba27d" />
        <circle cx="42.4" cy="29.5" r="2.7" fill="#dba27d" />
        <ellipse cx="32" cy="28" rx="10.6" ry="12.2" fill="#e6b08a" />
        <path d="M20.8 28.5c-1.6-10 4-16.3 11.6-16.3 8.2 0 13 5.4 11.1 16-1-5.6-4.6-8.7-9.6-9.3-3.4 2.6-8.3 3.4-13.1 9.6z" fill="#2b1d16" />
        <path d="M26.3 26.2c1-.7 2.3-.8 3.4-.3M34.3 25.9c1.1-.5 2.4-.4 3.4.3" stroke="#2b1d16" strokeWidth="1.1" strokeLinecap="round" fill="none" />
        <ellipse cx="28" cy="29.6" rx="1.15" ry="1.3" fill="#2b1d16" />
        <ellipse cx="36" cy="29.6" rx="1.15" ry="1.3" fill="#2b1d16" />
        <path d="M31.6 30.5c-.6 1.6-.8 2.6.6 2.8" stroke="#b97b5c" strokeWidth=".9" strokeLinecap="round" fill="none" />
        <path d="M28.6 35.2q3.4 2.6 6.8 0" stroke="#8f4f3e" strokeWidth="1.2" strokeLinecap="round" fill="none" />
      </g>
    </svg>
  );
}
