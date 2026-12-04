import { redirect } from "next/navigation";
import { env, hasXCredentials } from "@/lib/config";
import { currentUser } from "@/lib/session";

const ERRORS: Record<string, string> = {
  not_invited: "This app is invite-only. Ask the person who shared it with you to invite your X handle.",
  blocked: "This account doesn't have access. Ask the person who shared the app with you.",
  credentials: "Sign-in isn't configured yet (X app keys are missing).",
  invalid_state: "The sign-in link expired. Try again.",
  token_exchange_failed: "X didn't complete the sign-in. Try again.",
  access_denied: "You cancelled the sign-in on X.",
};

export default async function LoginPage(props: PageProps<"/login">) {
  if (await currentUser()) redirect("/");
  const sp = await props.searchParams;
  const error = typeof sp.error === "string" ? sp.error : null;
  const handle = typeof sp.handle === "string" ? sp.handle : null;
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-8 shadow-sm">
        <div className="mb-1 text-lg font-semibold">Engagement Intel</div>
        <p className="mb-6 text-sm text-muted-foreground">
          See who engaged with your X posts and which of them fit your customer profile.
        </p>
        {error && (
          <div className="mb-4 rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-700">
            {ERRORS[error] ?? error}
            {(error === "not_invited" || error === "blocked") && handle && <div className="mt-1 text-xs">Signed in on X as @{handle}.</div>}
          </div>
        )}
        <a
          href="/api/auth/x/login"
          className={`flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-foreground text-sm font-medium text-background hover:opacity-90 ${hasXCredentials() ? "" : "pointer-events-none opacity-40"}`}
        >
          Sign in with 𝕏
        </a>
        {env.devLogin() && (
          <form action="/api/auth/dev" method="post" className="mt-3">
            <button className="h-9 w-full rounded-lg border border-border text-sm text-muted-foreground hover:text-foreground">
              Continue as demo user (local only)
            </button>
          </form>
        )}
        <p className="mt-6 text-xs text-muted-foreground">
          {env.openSignup() ? "Sign in with your X account to start." : "Invite-only."} We read your posts and their public engagement. We never post for
          you.
        </p>
      </div>
    </div>
  );
}
