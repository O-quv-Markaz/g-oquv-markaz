import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { storeUserImage } from "@/lib/image-upload";
import { can } from "@/lib/permissions";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

/** Admin sets a teacher's photo (used by the create/edit teacher dialogs). */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await userForAction(["ADMIN"]);
  if (!actor || !can(actor, "teacher:update", { id })) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!rateLimit(`upload:${actor.id}:${clientIp(req.headers)}`, 30, 10 * 60_000).ok) return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  const t = await db.user.findFirst({ where: { id, role: "TEACHER" }, select: { id: true } });
  if (!t) return NextResponse.json({ error: "notFound" }, { status: 404 });
  return storeUserImage(req, id, "avatar");
}
