import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { can } from "@/lib/permissions";
import { MAX_PDF_BYTES, parseBook } from "@/lib/picture-core";
import { saveBook } from "@/lib/picture-db";
import { extractPdfPages } from "@/lib/picture-pdf";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The admin uploads a book PDF: the text is read, cut into units and saved. The PDF itself is NOT kept and the text is never sent to a student. */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "picture:manage")) return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 });
  if (!rateLimit(`picture-book:${user.id}`, 6, 10 * 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > MAX_PDF_BYTES + 256 * 1024) return NextResponse.json({ ok: false, code: "tooLarge" }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File) || file.size === 0) return NextResponse.json({ ok: false, code: "badPdf" }, { status: 400 });
  if (file.size > MAX_PDF_BYTES) return NextResponse.json({ ok: false, code: "tooLarge" }, { status: 413 });
  const r = await extractPdfPages(new Uint8Array(await file.arrayBuffer()));
  if (!r.ok) {
    await audit({ actorId: user.id, action: "picture.book.reject", entityType: "PictureBook", entityId: "-", metadata: { code: r.code, name: file.name.slice(0, 120) } });
    return NextResponse.json({ ok: false, code: r.code }, { status: 400 });
  }
  const parsed = parseBook(r.pages);
  if (parsed.units.length === 0) return NextResponse.json({ ok: false, code: "noUnits" }, { status: 400 });
  const title = String(form.get("title") ?? "").trim().slice(0, 120) || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").slice(0, 120);
  const saved = await saveBook(user, { title, originalName: file.name, pages: r.pages.length, sizeBytes: file.size }, parsed);
  return saved.ok ? NextResponse.json({ ok: true, id: saved.id, units: parsed.units.length }) : NextResponse.json({ ok: false, code: saved.code }, { status: 400 });
}
