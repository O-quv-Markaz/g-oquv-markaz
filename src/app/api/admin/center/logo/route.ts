import { NextResponse } from "next/server";
import { removeLogo, saveLogo } from "@/lib/center-profile";
import { LOGO_MAX_BYTES } from "@/lib/center-core";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";

async function admin() { const u = await userForAction(["ADMIN"]); return u && can(u, "center:manage") ? u : null; }

export async function POST(req: Request) {
  const u = await admin();
  if (!u) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "noFile" }, { status: 400 });
  if (file.size > LOGO_MAX_BYTES) return NextResponse.json({ error: "tooLarge" }, { status: 413 });
  const r = await saveLogo(u.id, Buffer.from(await file.arrayBuffer()));
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.error === "tooLarge" ? 413 : 415 });
}
export async function DELETE() {
  const u = await admin();
  if (!u) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  await removeLogo(u.id);
  return NextResponse.json({ ok: true });
}
