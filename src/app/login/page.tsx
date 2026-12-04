import { redirect } from "next/navigation";
import { Lock, ShieldCheck } from "lucide-react";
import { LeadToast, Mark, XLogo } from "@/components/brand";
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
            <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
              {open && "New here? The same button creates your account. "}By continuing you agree to the{" "}
              <a href="/terms" className="underline hover:text-foreground">
                Terms
              </a>{" "}
              and{" "}
              <a href="/privacy" className="underline hover:text-foreground">
                Privacy policy
              </a>
              .
            </p>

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
        <div className="flex gap-4 text-xs text-muted-foreground">
          <span>© {new Date().getFullYear()} Engagement Intel</span>
          <a href="/privacy" className="hover:text-foreground">
            Privacy
          </a>
          <a href="/terms" className="hover:text-foreground">
            Terms
          </a>
        </div>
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
