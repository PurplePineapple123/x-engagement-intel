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
        <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-semibold text-sky-800">JR</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <div className="truncate text-[13px]">
              <span className="font-semibold">Head of Growth</span>
              <span className="text-muted-foreground"> · B2B SaaS</span>
            </div>
            <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-200 ring-inset">
              Qualified 94
            </span>
          </div>
          <p className="mt-0.5 text-[12px] leading-snug text-muted-foreground">Asked how you priced it. Runs outbound at a seed-stage SaaS.</p>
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
