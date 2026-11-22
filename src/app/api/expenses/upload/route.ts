import { NextResponse } from "next/server";
import { saveAttachment, ATTACH_MAX } from "@/lib/expense-db";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Receipt upload (admin only, ≤ 5 MB, type checked from the file's own bytes). Returns the storage key to attach to an expense. */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!rateLimit(`exp-upload:${user.id}`, 30, 60_000).ok) return NextResponse.json({ error: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > ATTACH_MAX + 64 * 1024) return NextResponse.json({ error: "tooLarge" }, { status: 413 });
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "badFile" }, { status: 400 });
  const r = await saveAttachment(user, Buffer.from(await file.arrayBuffer()));
  return r.ok ? NextResponse.json({ ok: true, key: r.key }) : NextResponse.json({ error: r.code }, { status: r.code === "tooLarge" ? 413 : r.code === "forbidden" ? 403 : 400 });
}
