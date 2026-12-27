import { readOptionImage } from "@/lib/picture-db";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One variant picture: the admin, or a student of a group the exercise is published to. Never public, never cached by shared caches. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await userForAction(["ADMIN", "STUDENT"]);
  if (!user) return new Response("Forbidden", { status: 403 });
  const img = await readOptionImage(user, (await params).id);
  if (!img) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(img), { headers: { "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=3600" } });
}
