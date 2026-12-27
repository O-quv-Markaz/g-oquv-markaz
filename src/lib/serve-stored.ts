import "server-only";
import { Readable } from "node:stream";
import { sanitizeFileName } from "./learn-core";
import { storage } from "./storage";

const INLINE = new Set(["PDF", "AUDIO", "IMAGE"]);

/**
 * Streams one stored object with HTTP Range support (audio seeking, PDF viewers). The caller has ALREADY authorized the request.
 * PDF / audio / images open inline, office documents are attachments; the storage path is never exposed; a locked-down CSP stops any active content.
 */
export async function serveStored(req: Request, f: { storageKey: string; mimeType: string; kind: string; originalName: string }): Promise<Response> {
  const size = await storage.size(f.storageKey);
  if (size === null) return new Response("Not found", { status: 404 });
  const wantsDownload = new URL(req.url).searchParams.get("download") === "1";
  const inline = INLINE.has(f.kind) && !wantsDownload;
  const headers = new Headers({
    "Content-Type": f.mimeType || "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(sanitizeFileName(f.originalName))}`,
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
  return new Response(Readable.toWeb(storage.openReader(f.storageKey, { start, end })) as ReadableStream, { status, headers });
}
