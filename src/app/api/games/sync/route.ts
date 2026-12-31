import { NextResponse } from "next/server";
import { syncOps } from "@/lib/game-sync-db";
import { syncRequestSchema } from "@/lib/game-sync-schema";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The offline games app sends its queue here (idempotent: a record with a known client UUID is answered "duplicate"). */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user || !can(user, "game:manage")) return NextResponse.json({ ok: false, code: user ? "forbidden" : "unauthorized" }, { status: user ? 403 : 401 });
  if (!rateLimit(`game-sync:${user.id}`, 60, 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > 6 * 1024 * 1024) return NextResponse.json({ ok: false, code: "tooLarge" }, { status: 413 });
  const body = await req.json().catch(() => null);
  const parsed = syncRequestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  return NextResponse.json({ ok: true, results: await syncOps(user, parsed.data.ops) });
}
