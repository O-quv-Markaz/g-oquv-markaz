import "server-only";
import type { Prisma } from "@prisma/client";
import { addDays, diffDays, invoiceStatus, type BillingSettings, type InvoiceStatus, type Ymd } from "./billing-core";
import { creditOf, ensureInvoices, getBillingSettings } from "./billing-db";
import { db } from "./db";
import { normalizeSearch } from "./search";
import { localDateKey } from "./schedule";

/**
 * Read models for the payment screens. `Scope` is how much money the caller may see: an admin sees the whole center,
 * a teacher only students and groups of their OWN groups. Callers authorize first (can(...)); the scope is applied here too.
 */
export interface Scope { teacherId?: string }
export const scopeOf = (u: { id: string; role: string }): Scope => (u.role === "ADMIN" ? {} : { teacherId: u.id });

const startOfDay = (ymd: Ymd) => new Date(`${ymd}T00:00:00+05:00`);
const monthStart = (ymd: Ymd) => `${ymd.slice(0, 7)}-01`;
const addMonths = (ymd: Ymd, n: number): Ymd => { const y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7)) - 1 + n; const yy = y + Math.floor(m / 12), mm = ((m % 12) + 12) % 12; return `${yy}-${String(mm + 1).padStart(2, "0")}-01`; };

/** Group ids a teacher owns (any non-archived), or null when the scope is unrestricted. */
async function scopedGroupIds(scope: Scope): Promise<string[] | null> {
  if (!scope.teacherId) return null;
  return (await db.group.findMany({ where: { teacherId: scope.teacherId, status: { not: "ARCHIVED" } }, select: { id: true } })).map((g) => g.id);
}
const studentScope = (scope: Scope): Prisma.UserWhereInput =>
  scope.teacherId ? { enrollments: { some: { status: "ACTIVE", group: { teacherId: scope.teacherId } } } } : {};

// ---------- invoice rows ----------
export interface InvoiceRow {
  id: string; groupId: string; groupName: string; periodStart: string; periodEnd: string; dueDate: string;
  amount: number; originalAmount: number; adjusted: boolean; adjustReason: string | null;
  paid: number; outstanding: number; status: InvoiceStatus; daysLate: number; daysLeft: number;
}
type InvoiceRec = { id: string; groupId: string; periodStart: string; periodEnd: string; dueDate: string; amount: number; originalAmount: number; adjustReason: string | null; paidAmount: number };

function toRow(i: InvoiceRec, names: Map<string, string>, today: Ymd, s: BillingSettings): InvoiceRow {
  const paid = i.paidAmount;
  const status = invoiceStatus({ amount: i.amount, paid, dueDate: i.dueDate }, today, s);
  const d = diffDays(i.dueDate, today); // > 0: days past the due date
  return {
    id: i.id, groupId: i.groupId, groupName: names.get(i.groupId) ?? "—", periodStart: i.periodStart, periodEnd: i.periodEnd, dueDate: i.dueDate,
    amount: i.amount, originalAmount: i.originalAmount, adjusted: i.amount !== i.originalAmount, adjustReason: i.adjustReason,
    paid, outstanding: Math.max(0, i.amount - paid), status, daysLate: Math.max(0, d), daysLeft: Math.max(0, -d),
  };
}
async function groupNames(ids: string[]) {
  const groups = await db.group.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(groups.map((g) => [g.id, g.name]));
}

// ---------- one student ----------
export interface PaymentRow { id: string; receiptNo: number; amount: number; method: string; paidAt: string; note: string | null; status: string; voidReason: string | null; receivedBy: string }
export interface StudentBilling { settings: BillingSettings; invoices: InvoiceRow[]; payments: PaymentRow[]; credit: number; totalOutstanding: number; overdueAmount: number; next: InvoiceRow | null }

/** One student's invoices, payments and credit (generates missing invoices first). The caller authorizes (can "payment:read"). */
export async function getStudentBilling(studentId: string, now: Date): Promise<StudentBilling> {
  await ensureInvoices(now, { studentId });
  const [settings, invoices, payments, { credit }] = await Promise.all([
    getBillingSettings(),
    db.invoice.findMany({ where: { studentId }, orderBy: [{ dueDate: "desc" }] }),
    db.payment.findMany({ where: { studentId }, orderBy: [{ paidAt: "desc" }, { receiptNo: "desc" }], include: { receivedBy: { select: { fullName: true } } } }),
    creditOf(studentId),
  ]);
  const names = await groupNames(invoices.map((i) => i.groupId));
  const today = localDateKey(now);
  const rows = invoices.map((i) => toRow(i, names, today, settings));
  const open = rows.filter((r) => r.outstanding > 0).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return {
    settings, invoices: rows, credit,
    payments: payments.map((p) => ({ id: p.id, receiptNo: p.receiptNo, amount: p.amount, method: p.method, paidAt: p.paidAt.toISOString(), note: p.note, status: p.status, voidReason: p.voidReason, receivedBy: p.receivedBy.fullName })),
    totalOutstanding: rows.reduce((x, r) => x + r.outstanding, 0),
    overdueAmount: rows.filter((r) => r.status === "OVERDUE").reduce((x, r) => x + r.outstanding, 0),
    next: open[0] ?? null,
  };
}

// ---------- the "record payment" flow ----------
export interface PayContext {
  student: { id: string; fullName: string; phone: string };
  credit: number; totalOutstanding: number;
  invoices: { id: string; label: string; groupName: string; dueDate: string; outstanding: number; status: InvoiceStatus }[];
  /** the sum of invoices already due (due date today or earlier) */
  dueNow: number;
  /** the next invoice that is not due yet (or the monthly fee when it is not generated yet) */
  nextMonth: number;
}
export async function getPayContext(studentId: string, now: Date): Promise<PayContext | null> {
  const student = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, fullName: true, phone: true } });
  if (!student) return null;
  const b = await getStudentBilling(studentId, now);
  const today = localDateKey(now);
  const open = b.invoices.filter((i) => i.outstanding > 0).sort((a, c) => a.dueDate.localeCompare(c.dueDate));
  let nextMonth = open.find((i) => i.dueDate > today)?.outstanding ?? 0;
  if (!nextMonth) {
    const e = await db.enrollment.findFirst({ where: { studentId, status: "ACTIVE" }, select: { monthlyFeeOverride: true, group: { select: { monthlyFee: true } } }, orderBy: { joinedAt: "desc" } });
    nextMonth = e ? (e.monthlyFeeOverride ?? e.group.monthlyFee) : 0;
  }
  return {
    student, credit: b.credit, totalOutstanding: b.totalOutstanding,
    invoices: open.map((i) => ({ id: i.id, label: `${i.groupName} · ${i.periodStart.slice(0, 10)}`, groupName: i.groupName, dueDate: i.dueDate, outstanding: i.outstanding, status: i.status })),
    dueNow: open.filter((i) => i.dueDate <= today).reduce((x, i) => x + i.outstanding, 0),
    nextMonth,
  };
}

export interface PayStudentHit { id: string; fullName: string; phone: string; groups: string[]; owes: number; credit: number; unpaid: number }
export async function searchPayStudents(scope: Scope, q: string): Promise<PayStudentHit[]> {
  const term = q.trim();
  if (term.length < 2) return [];
  const digits = term.replace(/\D/g, "");
  const students = await db.user.findMany({
    where: { role: "STUDENT", status: "ACTIVE", ...studentScope(scope), OR: [{ nameSearch: { contains: normalizeSearch(term) } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] },
    take: 8, orderBy: { fullName: "asc" },
    select: { id: true, fullName: true, phone: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true } } } }, invoices: { where: { status: { not: "PAID" } }, select: { amount: true, paidAmount: true } } },
  });
  return Promise.all(students.map(async (s) => ({
    id: s.id, fullName: s.fullName, phone: s.phone, groups: s.enrollments.map((e) => e.group.name),
    owes: s.invoices.reduce((x, i) => x + Math.max(0, i.amount - i.paidAmount), 0), unpaid: s.invoices.length, credit: (await creditOf(s.id)).credit,
  })));
}

// ---------- payments list ----------
export interface PaymentsFilter { from?: Ymd; to?: Ymd; method?: string; groupId?: string; receiverId?: string; status?: string; q?: string; page?: number }
export const PAYMENTS_PAGE = 25;
export interface PaymentListRow { id: string; receiptNo: number; amount: number; method: string; paidAt: string; note: string | null; status: string; voidReason: string | null; studentId: string; studentName: string; receivedBy: string; groups: string[] }

/** The WHERE of the payments list (scope + filters), shared by the screen and the export. */
export function paymentsAnd(scope: Scope, f: PaymentsFilter): Prisma.PaymentWhereInput[] {
  const and: Prisma.PaymentWhereInput[] = [{ student: studentScope(scope) }];
  if (f.from) and.push({ paidAt: { gte: startOfDay(f.from) } });
  if (f.to) and.push({ paidAt: { lt: startOfDay(addDays(f.to, 1)) } });
  if (f.method) and.push({ method: f.method });
  if (f.receiverId) and.push({ receivedById: f.receiverId });
  if (f.groupId) and.push({ student: { enrollments: { some: { groupId: f.groupId } } } });
  if (f.q?.trim()) { const d = f.q.replace(/\D/g, ""); and.push({ student: { OR: [{ nameSearch: { contains: normalizeSearch(f.q) } }, ...(d.length >= 3 ? [{ phone: { contains: d } }] : [])] } }); }
  return and;
}

export async function getPaymentsList(scope: Scope, f: PaymentsFilter) {
  const and = paymentsAnd(scope, f);
  const base: Prisma.PaymentWhereInput = { AND: and };
  const where: Prisma.PaymentWhereInput = f.status === "ACTIVE" || f.status === "VOIDED" ? { AND: [...and, { status: f.status }] } : base;
  const page = Math.max(1, f.page ?? 1);
  const [rows, total, active, voided] = await Promise.all([
    db.payment.findMany({
      where, orderBy: [{ paidAt: "desc" }, { receiptNo: "desc" }], skip: (page - 1) * PAYMENTS_PAGE, take: PAYMENTS_PAGE,
      include: { student: { select: { id: true, fullName: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true } } } } } }, receivedBy: { select: { fullName: true } } },
    }),
    db.payment.count({ where }),
    db.payment.aggregate({ where: { AND: [...and, { status: "ACTIVE" }] }, _sum: { amount: true }, _count: true }),
    db.payment.count({ where: { AND: [...and, { status: "VOIDED" }] } }),
  ]);
  return {
    rows: rows.map((p): PaymentListRow => ({ id: p.id, receiptNo: p.receiptNo, amount: p.amount, method: p.method, paidAt: p.paidAt.toISOString(), note: p.note, status: p.status, voidReason: p.voidReason, studentId: p.student.id, studentName: p.student.fullName, receivedBy: p.receivedBy.fullName, groups: p.student.enrollments.map((e) => e.group.name) })),
    total, page, pages: Math.max(1, Math.ceil(total / PAYMENTS_PAGE)),
    totals: { collected: active._sum.amount ?? 0, count: active._count, voided },
  };
}

/** Options for the filters: groups and staff members the caller may use. */
export async function paymentFilterOptions(scope: Scope) {
  const [groups, receivers] = await Promise.all([
    db.group.findMany({ where: { status: { not: "ARCHIVED" }, ...(scope.teacherId ? { teacherId: scope.teacherId } : {}) }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { role: { in: ["ADMIN", "TEACHER"] }, ...(scope.teacherId ? { id: scope.teacherId } : {}) }, orderBy: { fullName: "asc" }, select: { id: true, fullName: true } }),
  ]);
  return { groups, receivers };
}

// ---------- debtors ----------
export type DebtorBucket = "overdue" | "dueSoon" | "paidMonth" | "all";
export interface DebtorRow {
  studentId: string; fullName: string; phone: string; guardianPhone: string | null; groups: string[];
  amount: number; dueDate: Ymd; daysLate: number; daysLeft: number; lastPaymentAt: string | null; invoices: number;
}
export interface DebtorsData {
  rows: DebtorRow[]; bucket: DebtorBucket;
  totals: { totalDebt: number; debtors: number; dueSoon: number; paidMonth: number };
  counts: Record<DebtorBucket, number>;
}

/** One load, four buckets. Overdue = owed and today > due + grace; due soon = owed, due within dueSoonDays, not overdue. */
export async function getDebtors(scope: Scope, now: Date, opts: { bucket?: DebtorBucket; groupId?: string } = {}): Promise<DebtorsData> {
  await ensureInvoices(now);
  const settings = await getBillingSettings();
  const today = localDateKey(now);
  const groupIds = await scopedGroupIds(scope);
  const bucket = opts.bucket ?? "overdue";
  const invoices = await db.invoice.findMany({
    where: {
      ...(opts.groupId ? { groupId: opts.groupId } : {}), ...(groupIds ? { groupId: opts.groupId ? { in: groupIds.filter((g) => g === opts.groupId) } : { in: groupIds } } : {}),
      student: { status: "ACTIVE" },
      OR: [{ status: { not: "PAID" } }, { status: "PAID", periodStart: { lte: today }, periodEnd: { gte: today } }],
    },
    select: { id: true, studentId: true, groupId: true, dueDate: true, periodStart: true, periodEnd: true, amount: true, paidAmount: true, student: { select: { fullName: true, phone: true, guardianPhone: true } } },
  });
  const names = await groupNames(invoices.map((i) => i.groupId));
  const last = await db.payment.groupBy({ by: ["studentId"], where: { status: "ACTIVE", studentId: { in: [...new Set(invoices.map((i) => i.studentId))] } }, _max: { paidAt: true } });
  const lastBy = new Map(last.map((l) => [l.studentId, l._max.paidAt]));

  type Acc = Record<DebtorBucket, Map<string, DebtorRow>>;
  const acc: Acc = { overdue: new Map(), dueSoon: new Map(), paidMonth: new Map(), all: new Map() };
  const add = (b: DebtorBucket, i: (typeof invoices)[number], amount: number) => {
    const m = acc[b];
    const d = diffDays(i.dueDate, today);
    const cur = m.get(i.studentId);
    if (cur) {
      cur.amount += amount; cur.invoices++;
      if (!cur.groups.includes(names.get(i.groupId) ?? "—")) cur.groups.push(names.get(i.groupId) ?? "—");
      if (i.dueDate < cur.dueDate) { cur.dueDate = i.dueDate; cur.daysLate = Math.max(0, d); cur.daysLeft = Math.max(0, -d); }
    } else {
      const lp = lastBy.get(i.studentId);
      m.set(i.studentId, { studentId: i.studentId, fullName: i.student.fullName, phone: i.student.phone, guardianPhone: i.student.guardianPhone, groups: [names.get(i.groupId) ?? "—"], amount, dueDate: i.dueDate, daysLate: Math.max(0, d), daysLeft: Math.max(0, -d), lastPaymentAt: lp ? lp.toISOString() : null, invoices: 1 });
    }
  };
  for (const i of invoices) {
    const out = Math.max(0, i.amount - i.paidAmount);
    if (out > 0) {
      add("all", i, out);
      if (diffDays(addDays(i.dueDate, settings.graceDays), today) > 0) add("overdue", i, out);
      else { const until = diffDays(today, i.dueDate); if (until >= 0 && until <= settings.dueSoonDays) add("dueSoon", i, out); }
    } else add("paidMonth", i, i.amount);
  }
  const sorted = (m: Map<string, DebtorRow>) => [...m.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount || a.fullName.localeCompare(b.fullName));
  const totalDebt = [...acc.overdue.values()].reduce((x, r) => x + r.amount, 0);
  return {
    bucket, rows: sorted(acc[bucket]),
    totals: { totalDebt, debtors: acc.overdue.size, dueSoon: acc.dueSoon.size, paidMonth: acc.paidMonth.size },
    counts: { overdue: acc.overdue.size, dueSoon: acc.dueSoon.size, paidMonth: acc.paidMonth.size, all: acc.all.size },
  };
}

// ---------- dashboards ----------
export interface BillingSummary {
  collected: number; expected: number; debt: number; debtors: number; dueSoon: number;
  series: { month: string; collected: number; expected: number }[]; // month "YYYY-MM", oldest first
}
export async function getBillingSummary(scope: Scope, now: Date): Promise<BillingSummary> {
  const d = await getDebtors(scope, now, { bucket: "overdue" });
  const today = localDateKey(now);
  const m0 = monthStart(today), first = addMonths(m0, -5);
  const groupIds = await scopedGroupIds(scope);
  const inv = await db.invoice.findMany({ where: { dueDate: { gte: first, lt: addMonths(m0, 1) }, ...(groupIds ? { groupId: { in: groupIds } } : {}) }, select: { dueDate: true, amount: true } });
  // cash received: the whole center for an admin; for a teacher what went to invoices of their own groups
  const cash: { at: Date; amount: number }[] = groupIds
    ? (await db.paymentAllocation.findMany({ where: { invoice: { groupId: { in: groupIds } }, payment: { status: "ACTIVE", paidAt: { gte: startOfDay(first), lt: startOfDay(addMonths(m0, 1)) } } }, select: { amount: true, payment: { select: { paidAt: true } } } })).map((a) => ({ at: a.payment.paidAt, amount: a.amount }))
    : (await db.payment.findMany({ where: { status: "ACTIVE", paidAt: { gte: startOfDay(first), lt: startOfDay(addMonths(m0, 1)) } }, select: { paidAt: true, amount: true } })).map((p) => ({ at: p.paidAt, amount: p.amount }));
  const series = Array.from({ length: 6 }, (_, k) => {
    const month = addMonths(m0, k - 5).slice(0, 7);
    return { month, expected: inv.filter((i) => i.dueDate.startsWith(month)).reduce((x, i) => x + i.amount, 0), collected: cash.filter((c) => localDateKey(c.at).startsWith(month)).reduce((x, c) => x + c.amount, 0) };
  });
  const cur = series[5]!;
  return { collected: cur.collected, expected: cur.expected, debt: d.totals.totalDebt, debtors: d.totals.debtors, dueSoon: d.totals.dueSoon, series };
}

// ---------- one group ----------
export interface GroupPaymentRow { studentId: string; fullName: string; invoiceId: string | null; amount: number; paid: number; outstanding: number; status: InvoiceStatus | null; dueDate: string | null }
export async function getGroupPayments(groupId: string, now: Date) {
  await ensureInvoices(now);
  const settings = await getBillingSettings();
  const today = localDateKey(now);
  const members = await db.enrollment.findMany({
    where: { groupId, status: "ACTIVE" }, orderBy: { student: { fullName: "asc" } },
    select: { id: true, student: { select: { id: true, fullName: true } }, invoices: { where: { periodStart: { lte: today } }, orderBy: { periodStart: "desc" }, take: 1 } },
  });
  const rows: GroupPaymentRow[] = members.map((m) => {
    const i = m.invoices[0];
    if (!i) return { studentId: m.student.id, fullName: m.student.fullName, invoiceId: null, amount: 0, paid: 0, outstanding: 0, status: null, dueDate: null };
    const r = toRow(i, new Map(), today, settings);
    return { studentId: m.student.id, fullName: m.student.fullName, invoiceId: i.id, amount: r.amount, paid: r.paid, outstanding: r.outstanding, status: r.status, dueDate: r.dueDate };
  });
  const billed = rows.filter((r) => r.invoiceId);
  return { rows, paidCount: billed.filter((r) => r.status === "PAID").length, total: billed.length, expected: billed.reduce((x, r) => x + r.amount, 0), collected: billed.reduce((x, r) => x + r.paid, 0) };
}
