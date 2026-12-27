import { NextResponse } from "next/server";
import { activeGroupIds } from "@/lib/content-access";
import { sanitizeFileName } from "@/lib/learn-core";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";
import { streamUpload } from "@/lib/upload-stream";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (code: string, status: number) => NextResponse.json({ ok: false, code }, { status });
/** Students' files are capped lower than the library's limit (Settings -> Learning still applies on top). */
const STUDENT_MAX_MB = 20;

/**
 * Homework upload: `?scope=assignment` (the group's teacher or admin, files for a task) or `?scope=submission` (a student with an active group).
 * Same streaming, type-by-content and size checks as the materials library; stored as `h/<userId>/<random>.<ext>`.
 * The file is only a candidate until the assignment / submission is saved: the server re-checks ownership and existence then.
 */
export async function POST(req: Request) {
  const scope = new URL(req.url).searchParams.get("scope");
  if (scope !== "assignment" && scope !== "submission") return fail("badRequest", 400);
  const user = await userForAction(scope === "assignment" ? ["ADMIN", "TEACHER"] : ["STUDENT"]);
  if (!user) return fail("unauthorized", 401);
  if (scope === "assignment" && !can(user, "homework:create")) return fail("unauthorized", 401);
  if (scope === "submission" && (await activeGroupIds(user.id)).length === 0) return fail("unauthorized", 403);
  if (!rateLimit(`hw-upload:${user.id}`, 40, 60_000).ok) return fail("rateLimited", 429);
  let name = "";
  try { name = sanitizeFileName(decodeURIComponent(req.headers.get("x-file-name") ?? "")); } catch { return fail("badRequest", 400); }
  return streamUpload(req, { userId: user.id, prefix: "h", purpose: "file", name, maxMbCap: scope === "submission" ? STUDENT_MAX_MB : undefined });
}
