import "server-only";
import { Prisma } from "@prisma/client";
import { audit } from "./audit";
import { allocatePayments, baseStatus, BILLING_DEFAULTS, feeFor, planPeriods, type BillingSettings } from "./billing-core";
import { db } from "./db";
import { getPaySettings } from "./pay-settings";
import { localDateKey } from "./schedule";

type Client = Prisma.TransactionClient | typeof db;

/** Money transactions queue behind each other (SQLite has one writer): wait longer than Prisma's 2 s default. */
const TX = { maxWait: 20_000, timeout: 30_000 } as const;

export async function getBillingSettings(client: Client = db): Promise<BillingSettings> {
  const rows = await client.setting.findMany({ where: { key: { in: ["graceDays", "dueSoonDays"] } } });
  const m = new Map(rows.map((r) => [r.key, Number(r.value)]));
  const pick = (k: "graceDays" | "dueSoonDays") => { const v = m.get(k); return v !== undefined && Number.isInteger(v) && v >= 0 && v <= 30 ? v : BILLING_DEFAULTS[k]; };
  return { graceDays: pick("graceDays"), dueSoonDays: pick("dueSoonDays") };
}

/** Rebuilds the allocations of one student from scratch: active payments, oldest unpaid invoice first. */
export async function reallocate(tx: Client, studentId: string) {
  const [payments, invoices] = await Promise.all([
    tx.payment.findMany({ where: { studentId, status: "ACTIVE" }, select: { id: true, amount: true, paidAt: true, receiptNo: true } }),
    tx.invoice.findMany({ where: { studentId }, select: { id: true, amount: true, dueDate: true, periodStart: true, paidAmount: true, status: true } }),
  ]);
  const { allocations, credit, paid } = allocatePayments(
    payments.map((p) => ({ id: p.id, amount: p.amount, paidAt: p.paidAt.getTime(), seq: p.receiptNo })),
    invoices,
  );
  await tx.paymentAllocation.deleteMany({ where: { invoice: { studentId } } });
  if (allocations.length) await tx.paymentAllocation.createMany({ data: allocations });
  // keep the stored paid amount / base status of each invoice in sync (cheap debtor and report queries)
  for (const i of invoices) {
    const p = paid.get(i.id) ?? 0, st = baseStatus(i.amount, p);
    if (p !== i.paidAmount || st !== i.status) await tx.invoice.update({ where: { id: i.id }, data: { paidAmount: p, status: st } });
  }
  return { credit };
}

let lastEnsure = 0;
/** Tests / admin changes that must be visible immediately. */
export const resetEnsureThrottle = () => { lastEnsure = 0; };

export interface EnsureResult { created: number; removed: number; students: number }

/**
 * Idempotent invoice generation. Lazy (called when billing data is read, at most every 30 s unless `force`) and also
 * run by /api/cron/billing. For each enrollment it creates the missing monthly invoices from joinedAt up to
 * today + dueSoonDays and until the student left / the group ended, with the fee SNAPSHOT of today
 * (enrollment override, else the group fee). Invoices that start after a student left and have no money on them are
 * removed. Finally the credit of every touched student is re-applied.
 */
export async function ensureInvoices(now: Date, opts: { studentId?: string; force?: boolean; client?: Client } = {}): Promise<EnsureResult> {
  const client = opts.client ?? db;
  if (!opts.studentId && !opts.force && Date.now() - lastEnsure < 30_000) return { created: 0, removed: 0, students: 0 };
  if (!opts.studentId) lastEnsure = Date.now();

  const settings = await getBillingSettings(client);
  const today = localDateKey(now);
  const horizon = localDateKey(new Date(now.getTime() + settings.dueSoonDays * 86_400_000));
  const enrollments = await client.enrollment.findMany({
    where: { ...(opts.studentId ? { studentId: opts.studentId } : {}), student: { role: "STUDENT" } },
    select: {
      id: true, studentId: true, groupId: true, joinedAt: true, leftAt: true, billingDay: true, monthlyFeeOverride: true,
      group: { select: { monthlyFee: true, status: true, endDate: true, updatedAt: true } },
      invoices: { select: { id: true, periodStart: true, periodEnd: true, amount: true, _count: { select: { allocations: true } } }, orderBy: { periodStart: "asc" } },
    },
  });

  let created = 0, removed = 0;
  const touched = new Set<string>();
  for (const e of enrollments) {
    const joined = localDateKey(e.joinedAt);
    // the last day anything may start: the day the student left, else the group's end / archive day
    const ends = [e.leftAt ? localDateKey(e.leftAt) : null, e.group.endDate ? localDateKey(e.group.endDate) : null, !e.leftAt && e.group.status === "ARCHIVED" ? localDateKey(e.group.updatedAt) : null].filter((x): x is string => !!x).sort();
    const until = ends[0] ?? null;

    // drop unpaid invoices that start after the student left (they were generated ahead of time)
    if (until) {
      const stale = e.invoices.filter((i) => i.periodStart > until && i._count.allocations === 0);
      if (stale.length) { await client.invoice.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } }); removed += stale.length; touched.add(e.studentId); }
    }
    const fee = feeFor(e.group.monthlyFee, e.monthlyFeeOverride);
    if (fee <= 0) continue; // free group: nothing to bill
    const kept = e.invoices.filter((i) => !until || i.periodStart <= until || i._count.allocations > 0);
    const lastEnd = kept.length ? kept[kept.length - 1]!.periodEnd : null;
    const plan = planPeriods({ joined, billingDay: e.billingDay, lastEnd, horizon, until });
    for (const p of plan) {
      // PostgreSQL aborts the whole transaction on a unique violation, so a lost race is skipped in SQL (ON CONFLICT DO NOTHING), not caught
      const r = await client.invoice.createMany({ data: [{ enrollmentId: e.id, studentId: e.studentId, groupId: e.groupId, ...p, amount: fee, originalAmount: fee }], skipDuplicates: true });
      if (r.count > 0) { created++; touched.add(e.studentId); }
    }
  }
  void today;
  for (const s of touched) await reallocate(client, s);
  return { created, removed, students: touched.size };
}

// ---------- money operations (each runs in one transaction) ----------
export type OpError = "notFound" | "methodDisabled" | "futureDate" | "notStudent" | "alreadyVoid" | "forbidden";
export type PaymentView = { id: string; receiptNo: number; amount: number; method: string; paidAt: Date; note: string | null; status: string; duplicate?: boolean };

/** Arbitrary constant key of the advisory lock that serializes receipt-number allocation. */
const RECEIPT_LOCK = 7_301_001;

export async function recordPayment(
  actorId: string, now: Date,
  d: { studentId: string; amount: number; method: string; paidAt: string; note?: string; idempotencyKey: string },
): Promise<{ ok: true; payment: PaymentView; credit: number } | { ok: false; error: OpError }> {
  // A plain date ("2026-03-12") is resolved against the SERVER clock: today means "now", another day means noon that day.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(d.paidAt);
  const today = localDateKey(now);
  if (dateOnly && d.paidAt > today) return { ok: false, error: "futureDate" };
  const paidAt = dateOnly ? (d.paidAt === today ? now : new Date(`${d.paidAt}T12:00:00+05:00`)) : new Date(d.paidAt);
  if (paidAt.getTime() > now.getTime() + 60_000) return { ok: false, error: "futureDate" }; // 1 min of clock skew
  if (!(await getPaySettings()).methods.includes(d.method as never)) return { ok: false, error: "methodDisabled" }; // disabled in Settings -> Payments and prices
  const student = await db.user.findFirst({ where: { id: d.studentId, role: "STUDENT" }, select: { id: true } });
  if (!student) return { ok: false, error: "notStudent" };

  // double-submit protection: the same key returns the payment that already exists
  const existing = await db.payment.findUnique({ where: { idempotencyKey: d.idempotencyKey } });
  if (existing) {
    if (existing.studentId !== d.studentId) return { ok: false, error: "forbidden" };
    const { credit } = await creditOf(d.studentId);
    return { ok: true, payment: { ...existing, duplicate: true }, credit };
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return await db.$transaction(async (tx) => {
        // PostgreSQL runs transactions in parallel: take a transaction-scoped advisory lock so receipt numbers (max + 1) are
        // handed out one payment at a time, gap-free. Released automatically at commit/rollback.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RECEIPT_LOCK})`;
        await ensureInvoices(now, { studentId: d.studentId, client: tx });
        const last = await tx.payment.aggregate({ _max: { receiptNo: true } });
        const payment = await tx.payment.create({
          data: { studentId: d.studentId, amount: d.amount, method: d.method, paidAt, note: d.note || null, receivedById: actorId, receiptNo: (last._max.receiptNo ?? 0) + 1, idempotencyKey: d.idempotencyKey },
        });
        const { credit } = await reallocate(tx, d.studentId);
        await audit({ actorId, action: "payment.record", entityType: "Payment", entityId: payment.id, metadata: { studentId: d.studentId, receiptNo: payment.receiptNo, amount: d.amount, method: d.method, paidAt: paidAt.toISOString() } }, tx);
        return { ok: true as const, payment, credit };
      }, TX);
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const again = await db.payment.findUnique({ where: { idempotencyKey: d.idempotencyKey } });
        if (again) return { ok: true, payment: { ...again, duplicate: true }, credit: (await creditOf(d.studentId)).credit }; // lost the race to the same request
        continue; // receipt number taken by a concurrent payment: take the next one
      }
      throw err;
    }
  }
  throw new Error("Could not allocate a receipt number");
}

export async function creditOf(studentId: string, client: Client = db): Promise<{ credit: number }> {
  const [paid, alloc] = await Promise.all([
    client.payment.aggregate({ where: { studentId, status: "ACTIVE" }, _sum: { amount: true } }),
    client.paymentAllocation.aggregate({ where: { invoice: { studentId }, payment: { status: "ACTIVE" } }, _sum: { amount: true } }),
  ]);
  return { credit: (paid._sum.amount ?? 0) - (alloc._sum.amount ?? 0) };
}

/** Never deletes: marks the payment VOID and rebuilds the allocations without it. */
export async function voidPayment(actorId: string, now: Date, paymentId: string, reason: string): Promise<{ ok: true } | { ok: false; error: OpError }> {
  return db.$transaction(async (tx) => {
    const p = await tx.payment.findUnique({ where: { id: paymentId }, include: { allocations: { select: { invoiceId: true, amount: true } } } });
    if (!p) return { ok: false as const, error: "notFound" as const };
    if (p.status === "VOIDED") return { ok: false as const, error: "alreadyVoid" as const };
    await tx.payment.update({ where: { id: p.id }, data: { status: "VOIDED", voidedAt: now, voidedById: actorId, voidReason: reason } });
    await reallocate(tx, p.studentId);
    await audit({ actorId, action: "payment.void", entityType: "Payment", entityId: p.id, metadata: { studentId: p.studentId, receiptNo: p.receiptNo, amount: p.amount, reason, reversedAllocations: p.allocations } }, tx);
    return { ok: true as const };
  }, TX);
}

export async function adjustInvoice(actorId: string, now: Date, invoiceId: string, amount: number, reason: string): Promise<{ ok: true } | { ok: false; error: OpError }> {
  return db.$transaction(async (tx) => {
    const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
    if (!inv) return { ok: false as const, error: "notFound" as const };
    await tx.invoice.update({ where: { id: inv.id }, data: { amount, adjustReason: reason, adjustedById: actorId, adjustedAt: now } });
    await reallocate(tx, inv.studentId);
    await audit({ actorId, action: "invoice.adjust", entityType: "Invoice", entityId: inv.id, metadata: { studentId: inv.studentId, periodStart: inv.periodStart, from: inv.amount, to: amount, original: inv.originalAmount, reason } }, tx);
    return { ok: true as const };
  }, TX);
}

/** Per-student fee override and billing day. Only invoices generated afterwards are affected. */
export async function updateEnrollmentBilling(actorId: string, enrollmentId: string, d: { monthlyFeeOverride: number | null; billingDay: number | null }): Promise<{ ok: true } | { ok: false; error: OpError }> {
  return db.$transaction(async (tx) => {
    const e = await tx.enrollment.findUnique({ where: { id: enrollmentId }, select: { id: true, studentId: true, groupId: true, monthlyFeeOverride: true, billingDay: true } });
    if (!e) return { ok: false as const, error: "notFound" as const };
    await tx.enrollment.update({ where: { id: e.id }, data: { monthlyFeeOverride: d.monthlyFeeOverride, billingDay: d.billingDay } });
    await audit({ actorId, action: "enrollment.billing", entityType: "Enrollment", entityId: e.id, metadata: { studentId: e.studentId, groupId: e.groupId, from: { fee: e.monthlyFeeOverride, billingDay: e.billingDay }, to: { fee: d.monthlyFeeOverride, billingDay: d.billingDay } } }, tx);
    return { ok: true as const };
  }, TX);
}

/** Setting "teachersCanRecordPayments" (default on). */
export async function getTeachersCanRecord(client: Client = db): Promise<boolean> {
  const row = await client.setting.findUnique({ where: { key: "teachersCanRecordPayments" } });
  return row ? row.value !== "false" : true;
}

/** What can() needs for money actions on one student: teachers of their CURRENT groups, and the teacher switch. */
export async function moneyFacts(studentId: string) {
  const [rows, teachersCanRecord] = await Promise.all([
    db.enrollment.findMany({ where: { studentId, status: "ACTIVE" }, select: { group: { select: { teacherId: true } } } }),
    getTeachersCanRecord(),
  ]);
  return { id: studentId, groupTeacherIds: rows.map((r) => r.group.teacherId).filter((x): x is string => !!x), teachersCanRecord };
}
