import { db } from "@/lib/db";
import { storage } from "@/lib/storage";

export const runtime = "nodejs";

/** The center logo (public: it is shown on the landing and login pages). The ?v= query busts caches when the logo changes. */
export async function GET() {
  const row = await db.centerProfile.findUnique({ where: { id: "main" }, select: { logoPath: true } });
  const data = row?.logoPath ? await storage.get(row.logoPath) : null;
  if (!data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'" } });
}
