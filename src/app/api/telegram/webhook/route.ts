import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handleUpdate } from "@/lib/telegram-bot";
import type { TgUpdate } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function secretOk(req: Request): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET ?? "";
  if (secret.length < 16) return false; // not configured: the webhook is closed
  const given = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  const a = Buffer.from(given), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Telegram webhook: only requests carrying the secret header are processed; anything else is ignored with no detail. */
export async function POST(req: Request) {
  if (!secretOk(req)) return new NextResponse(null, { status: 401 });
  const update = (await req.json().catch(() => null)) as TgUpdate | null;
  if (update && typeof update === "object") await handleUpdate(update).catch(() => undefined); // always 200 so Telegram does not retry-storm
  return NextResponse.json({ ok: true });
}
export const GET = () => new NextResponse(null, { status: 404 });
