import { NextResponse } from "next/server";
import { z } from "zod";
import { processScan } from "@/lib/attendance-db";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { verifyToken } from "@/lib/qr";
import { rateLimit } from "@/lib/rate-limit";
import { getSettings } from "@/lib/settings";
import { userForAction } from "@/lib/session";

const body = z.object({
  token: z.string().max(200),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  accuracy: z.number().min(0).max(100_000).optional(),
  denied: z.boolean().optional(),
  choice: z.string().max(200).optional(),
});

/**
 * A student scans the shared center QR. Who is scanning comes ONLY from the session; the lesson is decided by the
 * server clock and the student's own enrollments. Nobody can scan for somebody else.
 */
export async function POST(req: Request) {
  const user = await userForAction(["STUDENT"]);
  if (!user || !can(user, "attendance:scan")) return NextResponse.json({ ok: false, code: "unauthorized" }, { status: 401 });
  const rl = rateLimit(`scan:${user.id}`, 15, 60_000);
  if (!rl.ok) return NextResponse.json({ ok: false, code: "rate_limited", retryAfterSec: rl.retryAfterSec }, { status: 429 });

  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, code: "bad_request" }, { status: 400 });
  const { token, lat, lng, accuracy, denied, choice } = parsed.data;

  const now = getNow();
  const settings = await getSettings();
  const verdict = verifyToken(token, { mode: settings.qrMode, version: settings.centerQrVersion, rotationSeconds: settings.qrRotationSeconds }, now.getTime());
  if (!verdict.ok) return NextResponse.json({ ok: false, code: `qr_${verdict.reason}` }, { status: 400 });

  const result = await processScan(user.id, now, settings, { geo: { lat, lng, accuracy, denied }, choice });
  return NextResponse.json(result);
}
