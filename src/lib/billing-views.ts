import "server-only";
import { addDays, invoiceStatus, outstanding, type BillingSettings, type InvoiceStatus } from "./billing-core";
import { creditOf, ensureInvoices, getBillingSettings } from "./billing-db";
import { db } from "./db";
import { localDateKey } from "./schedule";

export interface InvoiceRow {
  id: string; groupId: string; groupName: string; periodStart: string; periodEnd: string; dueDate: string;
  amount: number; originalAmount: number; adjusted: boolean; adjustReason: string | null;
  paid: number; outstanding: number; status: InvoiceStatus; daysOverdue: number;
}
export interface PaymentRow { id: string; receiptNo: number; amount: number; method: string; paidAt: string; note: string | null; status: string; voidReason: string | null; receivedBy: string }
export interface StudentBilling { settings: BillingSettings; invoices: InvoiceRow[]; payments: PaymentRow[]; credit: number; totalOutstanding: number; overdueAmount: number }

function row(i: { id: string; groupId: string; periodStart: string; periodEnd: string; dueDate: string; amount: number; originalAmount: number; adjustReason: string | null; allocations: { amount: number; payment: { status: string } }[] }, names: Map<string, string>, today: string, s: BillingSettings): InvoiceRow {
  const paid = i.allocations.filter((a) => a.payment.status === "ACTIVE").reduce((x, a) => x + a.amount, 0);
  const status = invoiceStatus({ amount: i.amount, paid, dueDate: i.dueDate }, today, s);
  const overdueSince = addDays(i.dueDate, s.graceDays);
  return {
    id: i.id, groupId: i.groupId, groupName: names.get(i.groupId) ?? "—", periodStart: i.periodStart, periodEnd: i.periodEnd, dueDate: i.dueDate,
    amount: i.amount, originalAmount: i.originalAmount, adjusted: i.amount !== i.originalAmount, adjustReason: i.adjustReason,
    paid, outstanding: outstanding({ amount: i.amount, paid }), status,
    daysOverdue: status === "OVERDUE" ? Math.max(1, Math.round((Date.parse(today) - Date.parse(overdueSince)) / 86_400_000)) : 0,
  };
}

/** One student's invoices, payments and credit. Generates missing invoices first. Callers authorize (can "payment:read"). */
export async function getStudentBilling(studentId: string, now: Date): Promise<StudentBilling> {
  await ensureInvoices(now, { studentId });
  const [settings, invoices, payments, { credit }] = await Promise.all([
    getBillingSettings(),
    db.invoice.findMany({ where: { studentId }, orderBy: [{ dueDate: "desc" }], include: { allocations: { select: { amount: true, payment: { select: { status: true } } } } } }),
    db.payment.findMany({ where: { studentId }, orderBy: [{ paidAt: "desc" }, { receiptNo: "desc" }], include: { receivedBy: { select: { fullName: true } } } }),
    creditOf(studentId),
  ]);
  const groups = await db.group.findMany({ where: { id: { in: [...new Set(invoices.map((i) => i.groupId))] } }, select: { id: true, name: true } });
  const names = new Map(groups.map((g) => [g.id, g.name]));
  const today = localDateKey(now);
  const rows = invoices.map((i) => row(i, names, today, settings));
  return {
    settings, invoices: rows, credit,
    payments: payments.map((p) => ({ id: p.id, receiptNo: p.receiptNo, amount: p.amount, method: p.method, paidAt: p.paidAt.toISOString(), note: p.note, status: p.status, voidReason: p.voidReason, receivedBy: p.receivedBy.fullName })),
    totalOutstanding: rows.reduce((x, r) => x + r.outstanding, 0),
    overdueAmount: rows.filter((r) => r.status === "OVERDUE").reduce((x, r) => x + r.outstanding, 0),
  };
}

export interface DebtorRow { studentId: string; fullName: string; phone: string; overdueAmount: number; totalOutstanding: number; oldestDue: string; maxDaysOverdue: number; invoices: number; credit: number }

/** Students with at least one OVERDUE invoice, biggest debt first. Admin only (the caller checks). */
export async function getDebtors(now: Date): Promise<DebtorRow[]> {
  await ensureInvoices(now);
  const settings = await getBillingSettings();
  const today = localDateKey(now);
  const invoices = await db.invoice.findMany({
    include: { allocations: { select: { amount: true, payment: { select: { status: true } } } }, student: { select: { id: true, fullName: true, phone: true, status: true } } },
  });
  const by = new Map<string, DebtorRow>();
  for (const i of invoices) {
    const r = row(i, new Map(), today, settings);
    if (r.outstanding <= 0) continue;
    const d = by.get(i.studentId) ?? { studentId: i.studentId, fullName: i.student.fullName, phone: i.student.phone ?? "", overdueAmount: 0, totalOutstanding: 0, oldestDue: r.dueDate, maxDaysOverdue: 0, invoices: 0, credit: 0 };
    d.totalOutstanding += r.outstanding; d.invoices++;
    if (r.status === "OVERDUE") { d.overdueAmount += r.outstanding; d.maxDaysOverdue = Math.max(d.maxDaysOverdue, r.daysOverdue); if (r.dueDate < d.oldestDue) d.oldestDue = r.dueDate; }
    by.set(i.studentId, d);
  }
  return [...by.values()].filter((d) => d.overdueAmount > 0).sort((a, b) => b.overdueAmount - a.overdueAmount || b.maxDaysOverdue - a.maxDaysOverdue);
}
