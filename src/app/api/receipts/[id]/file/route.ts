import { receiptFile } from "@/lib/receipt-db";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A receipt picture / PDF: the admin, the student it is about, or a parent with an ACTIVE link to that student. Never public. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await userForAction(["ADMIN", "STUDENT", "PARENT"]);
  if (!user) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const f = await receiptFile(user, id);
  if (!f) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { "Content-Type": f.mime, "Content-Disposition": `inline; filename="receipt.${f.mime === "application/pdf" ? "pdf" : "jpg"}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:" } });
}
