import "server-only";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import sharp from "sharp";
import { getUploadSettings } from "./learn-settings";
import { detectFile, kindAllowed, maxBytesFor, type FileKind } from "./learn-core";
import { storage, type StorageWriter } from "./storage";

const fail = (code: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, code, ...extra }, { status });
const rnd = () => randomBytes(16).toString("hex");

export interface StreamUploadOptions {
  userId: string;
  /** storage key prefix: `m` = materials library, `h` = homework */
  prefix: "m" | "h";
  purpose: "file" | "cover" | "image";
  name: string;
  /** extra ceiling in MB on top of the Settings -> Learning limits (homework from students) */
  maxMbCap?: number;
}

/**
 * Raw-body upload shared by the materials library and homework: the body is STREAMED to disk chunk by chunk, the real type is judged on the
 * first bytes (never the name), the size limit is enforced while streaming, a partial file is removed on any failure, images are re-encoded to WebP.
 * Stored under a random name `<prefix>/<userId>/<random>.<ext>`.
 */
export async function streamUpload(req: Request, o: StreamUploadOptions): Promise<NextResponse> {
  const { userId, prefix, purpose, name } = o;
  const user = { id: userId };
  if (!req.body) return fail("noFile", 400);
  const settings = await getUploadSettings();
  const declared = Number(req.headers.get("content-length") ?? 0);
  const cap = (mb: number) => Math.min(mb, o.maxMbCap ?? mb);
  const absoluteMax = cap(Math.max(settings.docMb, settings.imageMb)) * 1024 * 1024;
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
    const max = Math.min(maxBytesFor(d.kind, settings), cap(Infinity) === Infinity ? Infinity : cap(Infinity) * 1024 * 1024);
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
      key = `${prefix}/${user.id}/${rnd()}.webp`;
      await storage.put(key, out);
      return NextResponse.json({ ok: true, key, kind: "IMAGE", mime: "image/webp", ext: "webp", size: out.length, name, ...(prefix === "m" ? { url: `/api/media/${user.id}/${key.split("/").pop()}` } : {}) });
    }

    // 2b. documents and audio are streamed to disk
    key = `${prefix}/${user.id}/${rnd()}.${d.ext}`;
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
