import { NextResponse } from "next/server";
import { env } from "@/lib/config";
import { saveUser } from "@/lib/platforms/x/oauth";
import { safeNext, startSession } from "@/lib/session";

/** Local development only (DEV_LOGIN=on, never on Vercel): sign in as a demo admin without X. */
export async function POST(req: Request) {
  if (!env.devLogin()) return new NextResponse("Not found", { status: 404 });
  const me = { id: "dev-user", username: "demo_admin", name: "Demo admin", avatarUrl: null };
  await saveUser(null, me, true);
  await startSession(me.id);
  const next = safeNext((await req.formData().catch(() => null))?.get("next"));
  return NextResponse.redirect(new URL(next ?? "/", req.url), 303);
}
