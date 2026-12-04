import { NextResponse } from "next/server";
import { env } from "@/lib/config";
import { q } from "@/lib/db";
import { saveUser } from "@/lib/platforms/x/oauth";
import { safeNext, startSession } from "@/lib/session";

/** Local development only (DEV_LOGIN=on, never on Vercel): sign in as a demo admin (or a fresh account) without X. */
export async function POST(req: Request) {
  if (!env.devLogin()) return new NextResponse("Not found", { status: 404 });
  const form = await req.formData().catch(() => null);
  // as=new: a fresh non-admin account with a website on its X profile, to click through the first run.
  const fresh = form?.get("as") === "new";
  const me = fresh
    ? { id: `dev-new-${Date.now()}`, username: "maya_builds", name: "Maya Chen", avatarUrl: null }
    : { id: "dev-user", username: "demo_admin", name: "Demo admin", avatarUrl: null };
  await saveUser(null, me, !fresh);
  if (fresh) await q("UPDATE users SET x_website = 'https://fieldnote.app', x_bio = 'Building Fieldnote: customer calls in, product insights out.' WHERE id = $1", [me.id]);
  await startSession(me.id);
  const next = safeNext(form?.get("next"));
  return NextResponse.redirect(new URL(next ?? "/", req.url), 303);
}
