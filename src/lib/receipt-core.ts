/** Payment receipts without I/O: input rules, month list, statuses. */
import { z } from "zod";

export const RECEIPT_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type ReceiptStatus = (typeof RECEIPT_STATUSES)[number];
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;
export const RECEIPT_MIN_AMOUNT = 1_000, RECEIPT_MAX_AMOUNT = 100_000_000;
/** A person can have at most this many receipts waiting at once (keeps the queue clean). */
export const MAX_PENDING_PER_STUDENT = 10;

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s);
const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const receiptInputSchema = z.object({
  studentId: z.string().min(1).max(40),
  amount: z.number().int().min(RECEIPT_MIN_AMOUNT).max(RECEIPT_MAX_AMOUNT),
  paidOn: ymd,
  forMonth: ym,
  note: z.string().trim().max(300).optional().default(""),
});
export type ReceiptInput = z.infer<typeof receiptInputSchema>;
export const rejectReasonSchema = z.string().trim().min(3).max(300);

/** The months a receipt may be for: 12 months back up to 2 months ahead, as "YYYY-MM" (today = a Tashkent date key "YYYY-MM-DD"). */
export function monthOptions(today: string): string[] {
  const [y, m] = today.split("-").map(Number) as [number, number];
  const out: string[] = [];
  for (let i = -12; i <= 2; i++) { const d = new Date(Date.UTC(y, m - 1 + i, 1)); out.push(d.toISOString().slice(0, 7)); }
  return out;
}
/** Why a well-formed input is still not acceptable: a date in the future, older than a year, or a month out of range. */
export function inputProblem(i: Pick<ReceiptInput, "paidOn" | "forMonth">, today: string): "futureDate" | "tooOld" | "badMonth" | null {
  if (i.paidOn > today) return "futureDate";
  const y = Number(today.slice(0, 4)) - 1, limit = `${y}${today.slice(4)}`;
  if (i.paidOn < limit) return "tooOld";
  return monthOptions(today).includes(i.forMonth) ? null : "badMonth";
}
/** Pending receipts of this exact amount and size on the same day are the same upload sent twice. */
export const isDuplicateOf = (a: { amount: number; paidOn: string; size: number }, b: { amount: number; paidOn: string; size: number }) => a.amount === b.amount && a.paidOn === b.paidOn && a.size === b.size;
