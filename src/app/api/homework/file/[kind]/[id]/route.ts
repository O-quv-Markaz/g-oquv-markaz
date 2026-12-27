import { homeworkFile } from "@/lib/homework-db";
import { serveStored } from "@/lib/serve-stored";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The only way to read a homework file (kind a = teacher's attachment, s = student's file). Authorized on EVERY request by group and ownership. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string; id: string }> }) {
  const user = await userForAction();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const { kind, id } = await params;
  const f = await homeworkFile(user, kind, id);
  if (!f) return new Response("Not found", { status: 404 }); // same answer for "missing" and "not yours"
  return serveStored(req, f);
}
