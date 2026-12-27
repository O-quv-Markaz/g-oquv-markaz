import { NextResponse } from "next/server";
import { sanitizeFileName } from "@/lib/learn-core";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";
import { streamUpload } from "@/lib/upload-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (code: string, status: number, extra: Record<string, unknown> = {}) => NextResponse.json({ ok: false, code, ...extra }, { status });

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

  return streamUpload(req, { userId: user.id, prefix: "m", purpose: purpose as "file" | "cover" | "image", name });
}
