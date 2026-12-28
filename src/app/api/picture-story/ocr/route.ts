import { NextResponse } from "next/server";
import sharp from "sharp";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { readOcrPart, readScanPart } from "@/lib/picture-db";
import { OCR_MAX_PAGES } from "@/lib/picture-ocr";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PICTURE_BYTES = 3 * 1024 * 1024;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024; // Gemini accepts about 20 MB per request, with the text and base64 overhead
const input = z.object({
  number: z.coerce.number().int().min(1).max(99),
  unit: z.coerce.number().int().min(1).max(99),
  part: z.enum(["words", "story"]),
  from: z.coerce.number().int().min(1).max(9999),
  to: z.coerce.number().int().min(1).max(9999),
  title: z.string().trim().max(120).optional(),
});

/**
 * Scanned book: the browser sends the page pictures (JPEG) of ONE part of a unit, the WORD LIST pages or the story pages.
 * The PDF is never uploaded. The pictures are read by Gemini and forgotten; only the read text is saved.
 */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN"]);
  if (!user || !can(user, "picture:manage")) return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 });
  if (!rateLimit(`picture-ocr:${user.id}`, 30, 10 * 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > OCR_MAX_PAGES * MAX_PICTURE_BYTES + 256 * 1024) return NextResponse.json({ ok: false, code: "tooLarge" }, { status: 413 });
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const p = input.safeParse({ number: form.get("number"), unit: form.get("unit"), part: form.get("part"), from: form.get("from"), to: form.get("to"), title: form.get("title") ?? undefined });
  if (!p.success) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  if (p.data.to < p.data.from) return NextResponse.json({ ok: false, code: "badRange" }, { status: 400 });
  if (p.data.to - p.data.from + 1 > OCR_MAX_PAGES) return NextResponse.json({ ok: false, code: "tooManyPages" }, { status: 400 });
  // the default way: the browser read the pages with Tesseract and sends only the text (no picture, no PDF)
  if (form.get("method") !== "gemini") {
    const text = form.get("text");
    if (typeof text !== "string") return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
    const s = await readScanPart(user, { ...p.data, text });
    if (s.ok) return NextResponse.json({ ok: true, part: p.data.part, count: s.count, low: s.low, title: s.title, sectionId: s.sectionId, bookId: s.bookId });
    return NextResponse.json({ ok: false, code: s.code, detail: s.message?.slice(0, 400) }, { status: s.code === "forbidden" ? 403 : 400 });
  }
  const files = form.getAll("page");
  if (files.length !== p.data.to - p.data.from + 1 || !files.every((f): f is File => f instanceof File)) return NextResponse.json({ ok: false, code: "invalid" }, { status: 400 });
  const images: Buffer[] = [];
  let total = 0;
  for (const f of files as File[]) {
    if (f.size === 0 || f.size > MAX_PICTURE_BYTES) return NextResponse.json({ ok: false, code: "badImage" }, { status: 400 });
    const buf = Buffer.from(await f.arrayBuffer());
    const meta = await sharp(buf, { limitInputPixels: 40_000_000 }).metadata().catch(() => null); // must really be a JPEG picture
    if (!meta || meta.format !== "jpeg" || !meta.width || meta.width > 4000) return NextResponse.json({ ok: false, code: "badImage" }, { status: 400 });
    images.push(buf);
    total += buf.length;
    if (total > MAX_TOTAL_BYTES) return NextResponse.json({ ok: false, code: "geminiTooLarge", detail: `the pictures together are ${Math.round(total / 1048576)} MB (at most ${MAX_TOTAL_BYTES / 1048576} MB per request)` }, { status: 413 });
  }
  const r = await readOcrPart(user, { ...p.data, images });
  if (r.ok) return NextResponse.json({ ok: true, part: p.data.part, count: r.count, warnings: r.warnings, bookId: r.bookId });
  const status = r.code === "quota" ? 429 : r.code === "forbidden" ? 403 : r.code === "geminiServer" || r.code === "geminiNetwork" ? 502 : 400;
  // `detail` is the error text Gemini gave (no secret in it: it is cleaned of anything like a key)
  return NextResponse.json({ ok: false, code: r.code, detail: r.message?.slice(0, 400) }, { status });
}
