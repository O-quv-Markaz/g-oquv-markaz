import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { getUploadSettings } from "@/lib/learn-settings";
import { detectFile, kindAllowed, maxBytesFor, sanitizeFileName, type FileKind } from "@/lib/learn-core";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";
import { storage, type StorageWriter } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (code: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, code, ...extra }, { status });
const rnd = () => randomBytes(16).toString("hex");

/**
 * Raw-body upload (the browser sends the File itself with XHR, so it can show progress): the request body is STREAMED to disk chunk by chunk.
 * The real type is checked on the first bytes, never on the name; the size limit is enforced while streaming; a partial file is removed on any failure.
 * Stored under a random name `m/<userId>/<random>.<ext>`; images are re-encoded to WebP. Query: purpose = file | cover | image.
 * Headers: x-file-name (URI-encoded).
 */
export async function POST(req: Request) {
  const user = await userForAction(["ADMIN", "TEACHER"]);
  if (!user || !can(user, "content:create")) return fail("unauthorized", 401);
  if (!rateLimit(`upload:${user.id}`, 40, 60_000).ok) return fail("rateLimited", 429);
  const purpose = new URL(req.url).searchParams.get("purpose") ?? "file";
  if (!["file", "cover", "image"].includes(purpose)) return fail("badRequest", 400);
  let name = "";
  try { name = sanitizeFileName(decodeURIComponent(req.headers.get("x-file-name") ?? "")); } catch { return fail("badRequest", 400); }
  if (!req.body) return fail("noFile", 400);

  const settings = await getUploadSettings();
  const declared = Number(req.headers.get("content-length") ?? 0);
  const absoluteMax = Math.max(settings.docMb, settings.imageMb) * 1024 * 1024;
  if (declared > absoluteMax) return fail("tooLarge", 413);

  const reader = req.body.getReader();
  let writer: StorageWriter | null = null;
  let key = "";
  try {
    // 1. read until we can judge the type (first 4 KB or the end of the body)
    const head: Uint8Array[] = []; let headLen = 0; let done = false;
    while (headLen < 4096 && !done) { const r = await reader.read(); if (r.done) done = true; else { head.push(r.value); headLen += r.value.length; } }
    const first = new Uint8Array(headLen); { let o = 0; for (const c of head) { first.set(c, o); o += c.length; } }
    const d = detectFile(first, name);
    if (!d.ok) return fail(d.reason === "mismatch" ? "typeMismatch" : d.reason === "empty" ? "emptyFile" : "typeNotAllowed", 415);
    if (!kindAllowed(d.kind, settings)) return fail("typeDisabled", 415);
    if ((purpose === "cover" || purpose === "image") && d.kind !== "IMAGE") return fail("imageOnly", 415);
    const max = maxBytesFor(d.kind, settings);
    if (declared > max) return fail("tooLarge", 413, { maxMb: max / 1024 / 1024 });

    // 2a. images are small: collect (bounded by the image limit) and re-encode to WebP (strips metadata, bounds the size)
    if (d.kind === "IMAGE") {
      const parts: Uint8Array[] = [...head]; let total = headLen;
      while (!done) { const r = await reader.read(); if (r.done) break; total += r.value.length; if (total > max) { await reader.cancel().catch(() => undefined); return fail("tooLarge", 413, { maxMb: max / 1024 / 1024 }); } parts.push(r.value); }
      const buf = Buffer.concat(parts);
      let out: Buffer;
      try {
        const img = sharp(buf, { limitInputPixels: 40_000_000 }).rotate();
        out = purpose === "cover" ? await img.resize(960, 540, { fit: "cover" }).webp({ quality: 82 }).toBuffer() : await img.resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      } catch { return fail("typeMismatch", 415); }
      key = `m/${user.id}/${rnd()}.webp`;
      await storage.put(key, out);
      return NextResponse.json({ ok: true, key, kind: "IMAGE", mime: "image/webp", ext: "webp", size: out.length, name, url: `/api/media/${user.id}/${key.split("/").pop()}` });
    }

    // 2b. documents and audio are streamed to disk
    key = `m/${user.id}/${rnd()}.${d.ext}`;
    writer = await storage.openWriter(key);
    let total = 0;
    const push = async (c: Uint8Array) => { total += c.length; if (total > max) throw new Error("TOO_LARGE"); await writer!.write(c); };
    for (const c of head) await push(c);
    while (!done) { const r = await reader.read(); if (r.done) break; await push(r.value); }
    await writer.finish(); writer = null;
    return NextResponse.json({ ok: true, key, kind: d.kind, mime: d.mime, ext: d.ext, size: total, name });
  } catch (e) {
    if (writer) await writer.abort(); // no partial file is left behind
    await reader.cancel().catch(() => undefined);
    if (e instanceof Error && e.message === "TOO_LARGE") return fail("tooLarge", 413);
    return fail("uploadFailed", 500);
  }
}
