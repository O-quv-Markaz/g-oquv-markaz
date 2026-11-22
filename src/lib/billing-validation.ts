import { z } from "zod";
import { PAYMENT_METHODS, isYmd } from "./billing-core";

const reason = z.string().trim().min(3, { error: "reasonRequired" }).max(200, { error: "reasonRequired" });
const money = (max = 2_000_000_000) => z.number({ error: "amountInvalid" }).int({ error: "amountInvalid" }).min(0, { error: "amountInvalid" }).max(max, { error: "amountTooLarge" });

export const paymentInput = z.object({
  studentId: z.string().min(1, { error: "required" }),
  amount: money().refine((n) => n > 0, { error: "amountInvalid" }),
  method: z.enum(PAYMENT_METHODS as [string, ...string[]], { error: "methodInvalid" }),
  /** ISO instant; must not be in the future (checked against the server clock) */
  paidAt: z.string().refine((s) => !Number.isNaN(Date.parse(s)), { error: "dateInvalid" }),
  note: z.string().trim().max(300, { error: "noteTooLong" }).optional(),
  idempotencyKey: z.string().min(8, { error: "required" }).max(100, { error: "required" }),
});
export const voidInput = z.object({ paymentId: z.string().min(1), reason });
export const adjustInput = z.object({ invoiceId: z.string().min(1), amount: money(), reason });
export const enrollmentBillingInput = z.object({
  enrollmentId: z.string().min(1),
  monthlyFeeOverride: money().nullable(),
  billingDay: z.number({ error: "billingDayInvalid" }).int({ error: "billingDayInvalid" }).min(1, { error: "billingDayInvalid" }).max(28, { error: "billingDayInvalid" }).nullable(),
});
export const billingSettingsInput = z.object({
  graceDays: z.number({ error: "numberInvalid" }).int({ error: "numberInvalid" }).min(0, { error: "numberInvalid" }).max(30, { error: "numberInvalid" }),
  dueSoonDays: z.number({ error: "numberInvalid" }).int({ error: "numberInvalid" }).min(0, { error: "numberInvalid" }).max(30, { error: "numberInvalid" }),
  teachersCanRecordPayments: z.boolean({ error: "required" }),
});
export { isYmd };
