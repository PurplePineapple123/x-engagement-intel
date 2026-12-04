import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Check, X as XIcon } from "lucide-react";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { control } from "@/components/ui/control";
import { originFromHeaders, parseAuthorize } from "@/lib/mcp/oauth";
import { currentUser } from "@/lib/session";

export const metadata = { title: "Connect an AI app · Engagement Intel" };

function where(uri: string) {
  try {
    const u = new URL(uri);
    return u.protocol === "https:" || u.protocol === "http:" ? u.host : `${u.protocol}//${u.host}`;
  } catch {
    return uri;
  }
}

/** Consent screen an AI app (Claude, ChatGPT, Cursor...) sends the person to before it can read their data. */
export default async function AuthorizePage(props: PageProps<"/oauth/authorize">) {
  const sp = await props.searchParams;
  const query = new URLSearchParams(Object.entries(sp).flatMap(([k, v]) => (typeof v === "string" ? [[k, v]] : [])));
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`);
  const parsed = await parseAuthorize(query, originFromHeaders(await headers()));
  if ("redirectError" in parsed) redirect(parsed.redirectError.toString());

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-6 shadow-sm">
        {"fatal" in parsed ? (
          <>
            <div className="mb-1 text-base font-semibold">Can&apos;t connect this app</div>
            <p className="text-sm text-muted-foreground">{parsed.fatal} Try connecting again from the app.</p>
            <a href="/ai" className={`${control} mt-4`}>
              Back to AI tools
            </a>
          </>
        ) : (
          <>
            <div className="mb-4 flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-base font-semibold">
                {(parsed.ok.client.client_name ?? "?").slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="truncate text-base font-semibold">{parsed.ok.client.client_name ?? "An AI app"}</div>
                <div className="truncate text-xs text-muted-foreground">wants to read your Engagement Intel data</div>
              </div>
            </div>
            <ul className="mb-4 flex flex-col gap-1.5 text-sm">
              <li className="flex gap-2">
                <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                Read your posts, leads, verdicts, engagement history and costs
              </li>
              <li className="flex gap-2 text-muted-foreground">
                <XIcon className="mt-0.5 size-4 shrink-0" />
                Can&apos;t scan, enrich, spend money or change anything
              </li>
            </ul>
            <div className="mb-4 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
              {parsed.ok.client.kind === "cimd" ? "Verified app at " : "Self-registered app. Only allow it if you just started connecting it. Returns to "}
              <span className="font-medium text-foreground">{where(parsed.ok.client.kind === "cimd" ? parsed.ok.client.client_id : parsed.ok.redirectUri)}</span>.
              You can disconnect it any time under AI tools.
            </div>
            <form action="/api/oauth/authorize" method="post" className="flex items-center gap-2">
              <input type="hidden" name="q" value={query.toString()} />
              <div className="mr-auto flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                <Avatar src={user!.avatar_url} name={user!.username} size={18} />
                <span className="truncate">@{user!.username}</span>
              </div>
              <button type="submit" name="decision" value="deny" className={control}>
                Cancel
              </button>
              <Button type="submit" name="decision" value="allow" size="sm">
                Allow
              </Button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
