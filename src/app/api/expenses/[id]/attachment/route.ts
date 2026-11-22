import { attachmentOf } from "@/lib/expense-db";
import { storage } from "@/lib/storage";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const TYPES: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

/** A receipt is served only to an admin, never public, and as an attachment-safe type (sniffing disabled, sandboxed CSP). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await userForAction(["ADMIN"]);
  if (!user) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const key = await attachmentOf(user, id);
  const data = key ? await storage.get(key) : null;
  if (!key || !data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(data), { headers: { "Content-Type": TYPES[key.split(".").pop() ?? ""] ?? "application/octet-stream", "Content-Disposition": `inline; filename="receipt.${key.split(".").pop()}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" } });
}
