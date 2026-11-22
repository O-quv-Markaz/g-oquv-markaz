"use server";

import { getPaySettings } from "@/lib/pay-settings";
/** Payment methods enabled in Settings (the record-payment form offers only these). */
export async function enabledMethodsAction() { return (await getPaySettings()).methods; }

import { revalidatePath } from "next/cache";
import { adminActor, fail, staffActor } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { adjustInvoice, moneyFacts, recordPayment, resetEnsureThrottle, updateEnrollmentBilling, voidPayment } from "@/lib/billing-db";
import { getPayContext, scopeOf, searchPayStudents, type PayContext, type PayStudentHit } from "@/lib/billing-views";
import { z } from "zod";
import { adjustInput, billingSettingsInput, enrollmentBillingInput, paymentInput, voidInput } from "@/lib/billing-validation";
import { can } from "@/lib/permissions";
import { getNow } from "@/lib/now";
import { putSettings } from "@/lib/settings";

type Errors = Record<string, string>;
type Fail = { ok: false; errors: Errors };
const refresh = () => { resetEnsureThrottle(); revalidatePath("/", "layout"); };
const zodErrors = (e: { issues: { path: PropertyKey[]; message: string }[] }): Fail => ({ ok: false, errors: Object.fromEntries(e.issues.map((i) => [i.path.join(".") || "form", i.message])) });

/**
 * Admin, or a teacher for students of their OWN groups while the admin allows it. The idempotency key makes a double
 * click / retry return the same receipt.
 */
export async function recordPaymentAction(input: unknown): Promise<{ ok: true; receiptNo: number; paymentId: string; credit: number; duplicate: boolean } | Fail> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  if (!can(actor, "payment:record", await moneyFacts(parsed.data.studentId))) return fail("forbidden");
  const r = await recordPayment(actor.id, getNow(), parsed.data);
  if (!r.ok) return fail(r.error, r.error === "futureDate" ? "paidAt" : "form");
  refresh();
  return { ok: true, receiptNo: r.payment.receiptNo, paymentId: r.payment.id, credit: r.credit, duplicate: !!r.payment.duplicate };
}

/** Student search for the "record payment" flow: admins search everyone, teachers only their own groups' students. */
export async function searchPayStudentsAction(q: unknown): Promise<PayStudentHit[]> {
  const actor = await staffActor();
  if (!actor || !can(actor, "billing:list")) return [];
  const parsed = z.string().max(80).safeParse(q);
  return parsed.success ? searchPayStudents(scopeOf(actor), parsed.data) : [];
}

/** Balance, credit and unpaid invoices of one student, for the preview inside the record flow. */
export async function payContextAction(studentId: unknown): Promise<PayContext | null> {
  const actor = await staffActor();
  const parsed = z.string().min(1).safeParse(studentId);
  if (!actor || !parsed.success) return null;
  if (!can(actor, "payment:read", await moneyFacts(parsed.data))) return null;
  return getPayContext(parsed.data, getNow());
}

/** Admin only, mandatory reason. The payment is kept (status VOID) and the allocations are rebuilt without it. */
export async function voidPaymentAction(input: unknown): Promise<{ ok: true } | Fail> {
  const actor = await adminActor();
  if (!actor || !can(actor, "payment:void")) return fail("forbidden");
  const parsed = voidInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const r = await voidPayment(actor.id, getNow(), parsed.data.paymentId, parsed.data.reason);
  if (!r.ok) return fail(r.error);
  refresh();
  return { ok: true };
}

/** Admin only, mandatory reason: sets the amount of one invoice. */
export async function adjustInvoiceAction(input: unknown): Promise<{ ok: true } | Fail> {
  const actor = await adminActor();
  if (!actor || !can(actor, "invoice:adjust")) return fail("forbidden");
  const parsed = adjustInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const r = await adjustInvoice(actor.id, getNow(), parsed.data.invoiceId, parsed.data.amount, parsed.data.reason);
  if (!r.ok) return fail(r.error);
  refresh();
  return { ok: true };
}

/** Per-enrollment fee override (null = use the group fee) and billing day (null = the joining day). */
export async function updateEnrollmentBillingAction(input: unknown): Promise<{ ok: true } | Fail> {
  const actor = await adminActor();
  if (!actor || !can(actor, "billing:manage")) return fail("forbidden");
  const parsed = enrollmentBillingInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const r = await updateEnrollmentBilling(actor.id, parsed.data.enrollmentId, parsed.data);
  if (!r.ok) return fail(r.error);
  refresh();
  return { ok: true };
}

export async function saveBillingSettingsAction(input: unknown): Promise<{ ok: true } | Fail> {
  const actor = await adminActor();
  if (!actor || !can(actor, "settings:billing")) return fail("forbidden");
  const parsed = billingSettingsInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  await putSettings({ graceDays: parsed.data.graceDays, dueSoonDays: parsed.data.dueSoonDays, teachersCanRecordPayments: String(parsed.data.teachersCanRecordPayments) });
  await audit({ actorId: actor.id, action: "settings.billing", entityType: "Setting", entityId: "billing", metadata: parsed.data });
  refresh();
  return { ok: true };
}
