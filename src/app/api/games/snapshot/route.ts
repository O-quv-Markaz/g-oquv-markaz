import { NextResponse } from "next/server";
import { snapshotFor } from "@/lib/game-sync-db";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Everything the offline games app needs, for the signed-in admin / teacher only (a teacher gets only their own groups and students). */
export async function GET() {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user || !can(user, "game:manage")) return NextResponse.json({ ok: false, code: user ? "forbidden" : "unauthorized" }, { status: user ? 403 : 401, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ ok: true, user: { id: user.id, name: user.fullName, role: user.role }, ...(await snapshotFor(user)) }, { headers: { "Cache-Control": "no-store" } });
}
