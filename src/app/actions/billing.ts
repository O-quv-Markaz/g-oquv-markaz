"use server";

import { revalidatePath } from "next/cache";
import { adminActor, fail } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { adjustInvoice, recordPayment, resetEnsureThrottle, updateEnrollmentBilling, voidPayment } from "@/lib/billing-db";
import { adjustInput, billingSettingsInput, enrollmentBillingInput, paymentInput, voidInput } from "@/lib/billing-validation";
import { can } from "@/lib/permissions";
import { getNow } from "@/lib/now";
import { putSettings } from "@/lib/settings";

type Errors = Record<string, string>;
type Fail = { ok: false; errors: Errors };
const refresh = () => { resetEnsureThrottle(); revalidatePath("/", "layout"); };
const zodErrors = (e: { issues: { path: PropertyKey[]; message: string }[] }): Fail => ({ ok: false, errors: Object.fromEntries(e.issues.map((i) => [i.path.join(".") || "form", i.message])) });

/** Admin records a payment. The idempotency key makes a double click / retry return the same receipt. */
export async function recordPaymentAction(input: unknown): Promise<{ ok: true; receiptNo: number; paymentId: string; credit: number; duplicate: boolean } | Fail> {
  const actor = await adminActor();
  if (!actor || !can(actor, "payment:record")) return fail("forbidden");
  const parsed = paymentInput.safeParse(input);
  if (!parsed.success) return zodErrors(parsed.error);
  const r = await recordPayment(actor.id, getNow(), parsed.data);
  if (!r.ok) return fail(r.error, r.error === "futureDate" ? "paidAt" : "form");
  refresh();
  return { ok: true, receiptNo: r.payment.receiptNo, paymentId: r.payment.id, credit: r.credit, duplicate: !!r.payment.duplicate };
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
  await putSettings({ graceDays: parsed.data.graceDays, dueSoonDays: parsed.data.dueSoonDays });
  await audit({ actorId: actor.id, action: "settings.billing", entityType: "Setting", entityId: "billing", metadata: parsed.data });
  refresh();
  return { ok: true };
}
