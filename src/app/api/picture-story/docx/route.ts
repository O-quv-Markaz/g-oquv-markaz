import { NextResponse } from "next/server";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { importDocx } from "@/lib/picture-db";
import { DOCX_MAX_BYTES } from "@/lib/picture-docx";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const input = z.object({ number: z.coerce.number().int().min(1).max(99), title: z.string().trim().max(120).optional() });

/**
 * The admin uploads the book as ONE .docx (units with a WORD LIST table and a story with bold new words).
 * The file is read in memory and forgotten: only the text that is cut out of it is saved, and it is never sent to a student.
 */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "picture:manage")) return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 });
  if (!rateLimit(`picture-docx:${user.id}`, 10, 10 * 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > DOCX_MAX_BYTES + 256 * 1024) return NextResponse.json({ ok: false, code: "docxTooLarge" }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || file.size === 0) return NextResponse.json({ ok: false, code: "notDocx" }, { status: 400 });
  if (file.size > DOCX_MAX_BYTES) return NextResponse.json({ ok: false, code: "docxTooLarge" }, { status: 413 });
  const p = input.safeParse({ number: form.get("number"), title: form.get("title") ?? undefined });
  if (!p.success) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const r = await importDocx(user, { ...p.data, fileName: file.name, buffer: Buffer.from(await file.arrayBuffer()) });
  if (r.ok) return NextResponse.json({ ok: true, report: r.report });
  return NextResponse.json({ ok: false, code: r.code === "tooLarge" ? "docxTooLarge" : r.code, detail: r.message?.slice(0, 1200) }, { status: r.code === "forbidden" ? 403 : r.code === "tooLarge" ? 413 : 400 });
}
