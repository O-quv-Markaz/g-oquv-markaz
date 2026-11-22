import { storage } from "@/lib/storage";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";

/** Lesson images and covers (WebP made by the upload route). Random unguessable names, served to logged-in users only. */
export async function GET(_req: Request, { params }: { params: Promise<{ uid: string; name: string }> }) {
  if (!(await userForAction())) return new Response("Unauthorized", { status: 401 });
  const { uid, name } = await params;
  if (!/^[\w-]+$/.test(uid) || !/^[\w-]+\.webp$/.test(name)) return new Response("Not found", { status: 404 });
  const data = await storage.get(`m/${uid}/${name}`);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
}
