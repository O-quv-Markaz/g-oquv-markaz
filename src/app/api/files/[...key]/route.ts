import { auth } from "@/lib/auth";
import { storage } from "@/lib/storage";

/** Authorized file serving: any logged-in user may view avatars and covers. */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string[] }> }) {
  if (!(await auth())?.user?.id) return new Response("Unauthorized", { status: 401 });
  const { key } = await params;
  const k = key.join("/");
  if (!/^(avatars|covers)\/[\w-]+\/[\w-]+\.webp$/.test(k)) return new Response("Not found", { status: 404 });
  const data = await storage.get(k);
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), {
    headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" },
  });
}
