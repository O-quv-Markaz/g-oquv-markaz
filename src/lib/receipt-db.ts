import { randomUUID } from "node:crypto";
import "server-only";
import { audit } from "./audit";
import { PAYMENT_METHODS } from "./billing-core";
import { recordPayment } from "./billing-db";
import { getStudentBilling } from "./billing-views";
import { db } from "./db";
import { sniffAttachment } from "./expense-db";
import { notify, notifyMany } from "./notifications";
import { notifyParentsOf } from "./parent-notify";
import { activeChildIds } from "./parent-db";
import { getPaySettings } from "./pay-settings";
import { can } from "./permissions";
import { MAX_PENDING_PER_STUDENT, RECEIPT_MAX_BYTES, inputProblem, receiptInputSchema, rejectReasonSchema, isDuplicateOf } from "./receipt-core";
import { localDateKey } from "./schedule";
import { storage } from "./storage";
import { getNow } from "./now";
import { sendReceiptToAdmins } from "./telegram-receipts";

type U = { id: string; role: string };
export type ReceiptErr = { ok: false; code: "forbidden" | "notFound" | "invalid" | "futureDate" | "tooOld" | "badMonth" | "badFile" | "tooLarge" | "tooMany" | "duplicate" | "already" | "methodDisabled" | "failed" };
const fail = (code: ReceiptErr["code"]): ReceiptErr => ({ ok: false, code });
const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const KEY_RE = /^r\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;

/** Who may send / read receipts of this student: the student, or a parent with an ACTIVE link. Everyone else (teachers, other students) no. */
async function allowedFor(u: U, studentId: string, action: "receipt:submit" | "receipt:read"): Promise<boolean> {
  if (u.role === "STUDENT") return can(u as never, action, { id: studentId }) && u.id === studentId;
  if (u.role === "PARENT") return can(u as never, action, { id: studentId, linkedChildIds: await activeChildIds(u.id) });
  return false;
}

// ================================================================ sending
export async function submitReceipt(user: U, rawInput: unknown, file: Buffer, source: "WEB" | "TELEGRAM", now: Date = getNow()): Promise<{ ok: true; id: string } | ReceiptErr> {
  const p = receiptInputSchema.safeParse(rawInput);
  if (!p.success) return fail("invalid");
  const d = p.data;
  if (!(await allowedFor(user, d.studentId, "receipt:submit"))) return fail("forbidden");
  const problem = inputProblem(d, localDateKey(now));
  if (problem) return fail(problem);
  if (file.length > RECEIPT_MAX_BYTES) return fail("tooLarge");
  const ext = sniffAttachment(file); // the real type comes from the bytes, never from the name
  if (!ext) return fail("badFile");
  const student = await db.user.findFirst({ where: { id: d.studentId, role: "STUDENT", status: "ACTIVE" }, select: { id: true, fullName: true } });
  if (!student) return fail("notFound");
  const pending = await db.paymentReceipt.findMany({ where: { studentId: d.studentId, status: "PENDING" }, select: { amount: true, paidOn: true, size: true } });
  if (pending.length >= MAX_PENDING_PER_STUDENT) return fail("tooMany");
  if (pending.some((x) => isDuplicateOf(x, { amount: d.amount, paidOn: d.paidOn, size: file.length }))) return fail("duplicate");

  const key = `r/${randomUUID()}.${ext}`;
  await storage.put(key, file);
  const row = await db.paymentReceipt.create({ data: { studentId: d.studentId, submittedById: user.id, source, amount: d.amount, paidOn: d.paidOn, forMonth: d.forMonth, note: d.note || null, filePath: key, mime: MIME[ext]!, size: file.length } });
  await audit({ actorId: user.id, action: "receipt.submit", entityType: "PaymentReceipt", entityId: row.id, metadata: { studentId: d.studentId, amount: d.amount, forMonth: d.forMonth, source } });
  // tell the admins: in the app, and on Telegram with approve / reject buttons (never fails the upload)
  const by = (await db.user.findUnique({ where: { id: user.id }, select: { fullName: true } }))?.fullName ?? "";
  const admins = (await db.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } })).map((a) => a.id);
  await notifyMany(admins, "RECEIPT_SUBMITTED", { amount: d.amount.toLocaleString("en").replace(/,/g, " "), student: student.fullName, month: d.forMonth, by }, { telegram: false }).catch(() => undefined);
  await sendReceiptToAdmins(row.id).catch(() => undefined);
  return { ok: true, id: row.id };
}

// ================================================================ lists
export interface ReceiptRow {
  id: string; studentId: string; studentName: string; submittedByName: string; source: string; amount: number; paidOn: string; forMonth: string; note: string | null;
  mime: string; status: string; createdAt: string; reviewedAt: string | null; reviewerName: string | null; rejectReason: string | null; receiptNo: number | null; paymentVoided: boolean;
}
const select = {
  id: true, studentId: true, source: true, amount: true, paidOn: true, forMonth: true, note: true, mime: true, status: true, createdAt: true, reviewedAt: true, rejectReason: true,
  student: { select: { fullName: true } }, submittedBy: { select: { fullName: true } }, reviewedBy: { select: { fullName: true } }, payment: { select: { receiptNo: true, status: true } },
} as const;
type Raw = Awaited<ReturnType<typeof db.paymentReceipt.findMany<{ select: typeof select }>>>[number];
const view = (r: Raw): ReceiptRow => ({
  id: r.id, studentId: r.studentId, studentName: r.student.fullName, submittedByName: r.submittedBy.fullName, source: r.source, amount: r.amount, paidOn: r.paidOn, forMonth: r.forMonth, note: r.note,
  mime: r.mime, status: r.status, createdAt: r.createdAt.toISOString(), reviewedAt: r.reviewedAt?.toISOString() ?? null, reviewerName: r.reviewedBy?.fullName ?? null, rejectReason: r.rejectReason,
  receiptNo: r.payment?.receiptNo ?? null, paymentVoided: r.payment?.status === "VOIDED",
});

export interface DebtFacts { outstanding: number; overdue: number; credit: number }
export interface QueueRow extends ReceiptRow { debt: DebtFacts }
/** Admin: the queue (oldest first) or the decided ones (newest first), each with the student's debt next to it. */
export async function receiptQueue(user: U, status: "PENDING" | "DECIDED", now: Date = getNow(), take = 60): Promise<QueueRow[] | null> {
  if (!can(user as never, "receipt:review")) return null;
  const rows = await db.paymentReceipt.findMany({
    where: status === "PENDING" ? { status: "PENDING" } : { status: { in: ["APPROVED", "REJECTED"] } },
    orderBy: { createdAt: status === "PENDING" ? "asc" : "desc" }, take, select,
  });
  const debts = new Map<string, DebtFacts>();
  for (const sid of [...new Set(rows.map((r) => r.studentId))]) {
    const b = await getStudentBilling(sid, now);
    debts.set(sid, { outstanding: b.totalOutstanding, overdue: b.overdueAmount, credit: b.credit });
  }
  return rows.map((r) => ({ ...view(r), debt: debts.get(r.studentId)! }));
}
export const pendingReceiptCount = () => db.paymentReceipt.count({ where: { status: "PENDING" } });

/** A student's own receipts, or a linked child's for a parent (everyone else gets null). */
export async function receiptsOfStudent(user: U, studentId: string): Promise<ReceiptRow[] | null> {
  if (!(await allowedFor(user, studentId, "receipt:read"))) return null;
  return (await db.paymentReceipt.findMany({ where: { studentId }, orderBy: { createdAt: "desc" }, take: 30, select })).map(view);
}

export async function receiptFile(user: U, id: string): Promise<{ data: Buffer; mime: string } | null> {
  const r = await db.paymentReceipt.findUnique({ where: { id }, select: { studentId: true, filePath: true, mime: true } });
  if (!r || !KEY_RE.test(r.filePath)) return null;
  const ok = user.role === "ADMIN" ? can(user as never, "receipt:review") : await allowedFor(user, r.studentId, "receipt:read");
  if (!ok) return null;
  const data = await storage.get(r.filePath);
  return data ? { data, mime: r.mime } : null;
}

// ================================================================ review
const money = (n: number) => n.toLocaleString("en").replace(/,/g, " ");
async function tell(receiptId: string, status: "APPROVED" | "REJECTED", extra: { reason?: string; receiptNo?: number; amount: number }, now: Date) {
  const r = await db.paymentReceipt.findUnique({ where: { id: receiptId }, select: { studentId: true, forMonth: true, student: { select: { fullName: true } } } });
  if (!r) return;
  const payload = { status, amount: money(extra.amount), student: r.student.fullName, month: r.forMonth, reason: extra.reason ?? "", receiptNo: extra.receiptNo ?? 0 };
  const toParents = async () => notifyParentsOf(r.studentId, "RECEIPT_REVIEWED", (async () => ({ ...payload, child: r.studentId })), `receipt:${receiptId}:${status}`, { now }).catch(() => 0);
  // the student always hears; the parent who sent it (and the other linked parents) hear through the parent notifier
  await notify(r.studentId, "RECEIPT_REVIEWED", payload).catch(() => undefined);
  await toParents();
}

export async function approveReceipt(user: U, id: string, input: { amount?: number; method?: string } = {}, now: Date = getNow()): Promise<{ ok: true; receiptNo: number } | ReceiptErr> {
  if (!can(user as never, "receipt:review")) return fail("forbidden");
  const r = await db.paymentReceipt.findUnique({ where: { id } });
  if (!r) return fail("notFound");
  const amount = input.amount ?? r.amount;
  if (!Number.isInteger(amount) || amount < 1 || amount > 1_000_000_000) return fail("invalid");
  const settings = await getPaySettings();
  const method = input.method ?? (["BANK_TRANSFER", "CARD"].find((m) => settings.methods.includes(m as never)) ?? settings.methods[0] ?? "OTHER");
  if (!(PAYMENT_METHODS as readonly string[]).includes(method)) return fail("invalid");

  // Claim first, so two admins (or a double click) can never approve the same receipt twice. A claim that crashed before the payment was written
  // is resumed only after a minute (the payment itself is idempotent through its key).
  const stale = new Date(now.getTime() - 60_000);
  const claim = await db.paymentReceipt.updateMany({
    where: { id, OR: [{ status: "PENDING" }, { status: "APPROVED", paymentId: null, reviewedAt: { lt: stale } }] },
    data: { status: "APPROVED", reviewedById: user.id, reviewedAt: now },
  });
  if (claim.count === 0) return fail("already");
  const rec = await recordPayment(user.id, now, { studentId: r.studentId, amount, method, paidAt: r.paidOn, note: `Chek · ${r.forMonth}${r.note ? ` · ${r.note}` : ""}`.slice(0, 300), idempotencyKey: `receipt:${id}` }).catch(() => null);
  if (!rec || !rec.ok) {
    await db.paymentReceipt.updateMany({ where: { id, status: "APPROVED", paymentId: null }, data: { status: "PENDING", reviewedById: null, reviewedAt: null } }); // nothing was recorded: back to the queue
    return fail(rec && !rec.ok && rec.error === "methodDisabled" ? "methodDisabled" : rec && !rec.ok && rec.error === "futureDate" ? "futureDate" : "failed");
  }
  await db.paymentReceipt.update({ where: { id }, data: { paymentId: rec.payment.id } });
  await audit({ actorId: user.id, action: "receipt.approve", entityType: "PaymentReceipt", entityId: id, metadata: { studentId: r.studentId, paymentId: rec.payment.id, receiptNo: rec.payment.receiptNo, amount, askedAmount: r.amount, method } });
  await tell(id, "APPROVED", { amount, receiptNo: rec.payment.receiptNo }, now);
  return { ok: true, receiptNo: rec.payment.receiptNo };
}

export async function rejectReceipt(user: U, id: string, reasonRaw: unknown, now: Date = getNow()): Promise<{ ok: true } | ReceiptErr> {
  if (!can(user as never, "receipt:review")) return fail("forbidden");
  const reason = rejectReasonSchema.safeParse(reasonRaw);
  if (!reason.success) return fail("invalid");
  const r = await db.paymentReceipt.findUnique({ where: { id }, select: { id: true, studentId: true, amount: true } });
  if (!r) return fail("notFound");
  const done = await db.paymentReceipt.updateMany({ where: { id, status: "PENDING" }, data: { status: "REJECTED", reviewedById: user.id, reviewedAt: now, rejectReason: reason.data } });
  if (done.count === 0) return fail("already");
  await audit({ actorId: user.id, action: "receipt.reject", entityType: "PaymentReceipt", entityId: id, metadata: { studentId: r.studentId, amount: r.amount, reason: reason.data } });
  await tell(id, "REJECTED", { amount: r.amount, reason: reason.data }, now);
  return { ok: true };
}
