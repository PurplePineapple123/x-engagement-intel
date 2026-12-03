import { NextResponse } from "next/server";
import { crcResponse, handleActivityEvent, verifySignature } from "@/lib/platforms/x/webhook";

/** CRC challenge. X calls this on registration and periodically to re-validate. */
export async function GET(req: Request) {
  const token = new URL(req.url).searchParams.get("crc_token") ?? "";
  const r = crcResponse(token);
  if (!r) return NextResponse.json({ error: "invalid crc_token" }, { status: 400 });
  return NextResponse.json(r);
}

/** Event delivery. Signature-verified, idempotent, and discarded unless X_ACTIVITY_API=on. */
export async function POST(req: Request) {
  const raw = await req.text();
  const sig = req.headers.get("x-twitter-webhooks-signature-oauth2");
  if (!verifySignature(raw, sig)) return NextResponse.json({ error: "bad signature" }, { status: 401 });

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  // A delivery may contain one event or an array of events.
  const events = Array.isArray(body) ? body : [body];
  const outcomes = events.map((e) => handleActivityEvent(e as Parameters<typeof handleActivityEvent>[0]));
  return NextResponse.json({ ok: true, outcomes });
}
