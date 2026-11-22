import { Readable } from "node:stream";
import { db } from "@/lib/db";
import { accessibleMaterial } from "@/lib/content-access";
import { sanitizeFileName } from "@/lib/learn-core";
import { userForAction } from "@/lib/session";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INLINE = new Set(["PDF", "AUDIO", "IMAGE"]);

/**
 * The only way to read a material's file. Authorized on EVERY request (role, visibility, group entitlement, status), so a direct URL is useless to
 * anyone else. Never exposes the storage path. Supports HTTP Range (audio seeking, PDF.js). PDF / audio / images are served inline;
 * `?download=1` sends an attachment and is refused when the material is "no download"; office documents are attachments only.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await userForAction();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const m = await accessibleMaterial(user, id);
  if (!m || !m.storagePath) return new Response("Not found", { status: 404 }); // same answer for "missing" and "not yours"
  const wantsDownload = new URL(req.url).searchParams.get("download") === "1";
  const inline = INLINE.has(m.type) && !wantsDownload;
  if ((wantsDownload || !INLINE.has(m.type)) && !m.allowDownload && user.role === "STUDENT") return new Response("Downloads are disabled for this material", { status: 403 });

  const size = await storage.size(m.storagePath);
  if (size === null) return new Response("Not found", { status: 404 });
  const headers = new Headers({
    "Content-Type": m.mimeType ?? "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(sanitizeFileName(m.originalName ?? `${m.title}`))}`,
    "Accept-Ranges": "bytes", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  let start = 0, end = size - 1, status = 200;
  const range = req.headers.get("range");
  if (range) {
    const r = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!r || (r[1] === "" && r[2] === "")) return new Response("Bad range", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    if (r[1] === "") { start = Math.max(0, size - Number(r[2])); } else { start = Number(r[1]); if (r[2] !== "") end = Math.min(size - 1, Number(r[2])); }
    if (start > end || start >= size) return new Response("Range not satisfiable", { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    status = 206;
    headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  headers.set("Content-Length", String(end - start + 1));
  if (wantsDownload && status === 200) await db.material.update({ where: { id: m.id }, data: { downloadCount: { increment: 1 } } });
  return new Response(Readable.toWeb(storage.openReader(m.storagePath, { start, end })) as ReadableStream, { status, headers });
}
