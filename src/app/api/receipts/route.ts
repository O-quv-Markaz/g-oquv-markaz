import { NextResponse } from "next/server";
import { RECEIPT_MAX_BYTES } from "@/lib/receipt-core";
import { rateLimit } from "@/lib/rate-limit";
import { submitReceipt } from "@/lib/receipt-db";
import { userForAction } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A student or a parent sends a payment receipt (photo / PDF, up to 5 MB). Who it is for, the amount and the month come with the file; the server re-checks everything. */
export async function POST(req: Request) {
  const user = await userForAction(["STUDENT", "PARENT"]);
  if (!user) return NextResponse.json({ ok: false, code: "forbidden" }, { status: 403 });
  if (!rateLimit(`receipt:${user.id}`, 10, 10 * 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > RECEIPT_MAX_BYTES + 256 * 1024) return NextResponse.json({ ok: false, code: "tooLarge" }, { status: 413 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!form || !(file instanceof File)) return NextResponse.json({ ok: false, code: "badFile" }, { status: 400 });
  const str = (k: string) => String(form.get(k) ?? "");
  const r = await submitReceipt(user, { studentId: str("studentId"), amount: Number(str("amount")), paidOn: str("paidOn"), forMonth: str("forMonth"), note: str("note") }, Buffer.from(await file.arrayBuffer()), "WEB");
  return r.ok ? NextResponse.json({ ok: true, id: r.id }) : NextResponse.json({ ok: false, code: r.code }, { status: r.code === "forbidden" ? 403 : r.code === "tooLarge" ? 413 : 400 });
}
