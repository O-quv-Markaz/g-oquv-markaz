import "server-only";
import { audit } from "./audit";
import { lessonKey } from "./attendance-core";
import { loadCancelled } from "./attendance-db";
import { sanitizeText } from "./center-core";
import { db } from "./db";
import { salariesCategoryId } from "./expense-db";
import { notify } from "./notifications";
import { can } from "./permissions";
import {
  EXPENSE_METHODS, NEXT_STATUS, canDo, computeStatement, configInForce, countLessons, isMonth, monthInstants, monthRange, teacherMaySee, totalFrom, validateConfig, type PayConfig, type PayrollAction,
} from "./payroll-core";
import { localDateKey } from "./schedule";
import type { CurrentUser } from "./session";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type PayErr = { ok: false; code: "forbidden" | "notFound" | "invalid" | "badMonth" | "futureMonth" | "wrongStatus" | "reasonRequired" | "dateInvalid" | "nothingSet" | "amountInvalid" | "percentInvalid" | "nothingToPay" | "methodInvalid" | "dateFuture" | "noPercentPay" };
const admin = (u: U) => can(u, "payroll:manage");
const clean = (s: string, n: number) => sanitizeText(s ?? "").slice(0, n);
const asConfig = (c: { effectiveFrom: string; fixedAmount: number | null; percentBps: number | null; perLessonRate: number | null }): PayConfig => ({ effectiveFrom: c.effectiveFrom, fixedAmount: c.fixedAmount, percentBps: c.percentBps, perLessonRate: c.perLessonRate });

// ---------------------------------------------------------------- pay configurations (per teacher, effective-dated)
export async function listPayConfigs(u: U, teacherId: string) {
  if (!admin(u)) return null;
  return db.teacherPayConfig.findMany({ where: { teacherId }, orderBy: { effectiveFrom: "desc" }, select: { id: true, effectiveFrom: true, fixedAmount: true, percentBps: true, perLessonRate: true, createdAt: true } });
}
export async function addPayConfig(u: U, teacherId: string, input: { effectiveFrom: string; fixedAmount: number | null; percentBps: number | null; perLessonRate: number | null }): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const issue = validateConfig(input);
  if (issue) return { ok: false, code: issue };
  const t = await db.user.findFirst({ where: { id: teacherId, role: "TEACHER" }, select: { id: true } });
  if (!t) return { ok: false, code: "notFound" };
  await db.$transaction(async (tx) => {
    const c = await tx.teacherPayConfig.create({ data: { teacherId, ...input, createdById: u.id } });
    await audit({ actorId: u.id, action: "payroll.config.add", entityType: "TeacherPayConfig", entityId: c.id, metadata: { teacherId, ...input } }, tx);
  });
  return { ok: true };
}

// ---------------------------------------------------------------- calculation
async function compute(teacherId: string, month: string, now: Date, adjustments: number[]) {
  const [configs, groups] = await Promise.all([
    db.teacherPayConfig.findMany({ where: { teacherId }, select: { effectiveFrom: true, fixedAmount: true, percentBps: true, perLessonRate: true } }),
    db.group.findMany({ where: { teacherId }, select: { id: true, name: true, status: true, startDate: true, endDate: true, schedule: { select: { id: true, weekday: true, startTime: true, endTime: true } } } }),
  ]);
  const config = configInForce(configs.map(asConfig), month);
  const ids = groups.map((g) => g.id);
  const { first, last } = monthRange(month);
  const [allocs, cancelled] = await Promise.all([
    // ACTIVE (non-voided) payments received in the month (Tashkent time), allocated to invoices of the teacher's groups
    ids.length ? db.paymentAllocation.findMany({ where: { payment: { status: "ACTIVE", paidAt: monthInstants(month) }, invoice: { groupId: { in: ids } } }, select: { amount: true, invoice: { select: { groupId: true } } } }) : Promise.resolve([]),
    ids.length ? loadCancelled(ids, first, last) : Promise.resolve(new Map<string, string>()), // cancelled lessons AND holidays
  ]);
  const collected = groups.map((g) => ({ groupId: g.id, name: g.name, amount: allocs.filter((a) => a.invoice.groupId === g.id).reduce((n, a) => n + a.amount, 0) })).filter((g) => g.amount > 0);
  const lessons = countLessons(groups.map((g) => ({ ...g, startDate: g.startDate, endDate: g.endDate })), month, now, (g, s, d) => cancelled.has(lessonKey(g, s, d))).filter((l) => l.count > 0);
  return { config, computed: computeStatement({ config, collected, lessons, adjustments }) };
}
const snapshotOf = (c: Awaited<ReturnType<typeof compute>>, now: Date) => JSON.stringify({ lines: c.computed.lines, rawTotal: c.computed.rawTotal, negative: c.computed.negative, configFrom: c.config?.effectiveFrom ?? null, calculatedAt: now.toISOString() });

/** Creates or refreshes DRAFT statements for the month for every active teacher with a pay configuration. Approved / paid statements are never touched. */
export async function calculateMonth(u: U, month: string, now: Date): Promise<{ ok: true; created: number; refreshed: number; skipped: number; noConfig: number } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  if (!isMonth(month)) return { ok: false, code: "badMonth" };
  if (month > localDateKey(now).slice(0, 7)) return { ok: false, code: "futureMonth" };
  const teachers = await db.user.findMany({ where: { role: "TEACHER", status: "ACTIVE" }, select: { id: true } });
  let created = 0, refreshed = 0, skipped = 0, noConfig = 0;
  for (const t of teachers) {
    const st = await db.payrollStatement.findUnique({ where: { teacherId_periodMonth: { teacherId: t.id, periodMonth: month } }, include: { adjustments: { select: { amount: true } } } });
    if (st && st.status !== "DRAFT") { skipped++; continue; }
    const c = await compute(t.id, month, now, st?.adjustments.map((a) => a.amount) ?? []);
    if (!c.config && !st) { noConfig++; continue; }
    const k = c.computed;
    const data = { fixedAmount: k.fixedAmount, collectedBase: k.collectedBase, percentBps: k.percentBps, percentAmount: k.percentAmount, lessonsCount: k.lessonsCount, perLessonRate: k.perLessonRate, lessonsAmount: k.lessonsAmount, adjustmentsTotal: k.adjustmentsTotal, total: k.total, snapshot: snapshotOf(c, now) };
    if (st) { await db.payrollStatement.update({ where: { id: st.id }, data }); refreshed++; }
    else { await db.payrollStatement.create({ data: { teacherId: t.id, periodMonth: month, ...data } }); created++; }
  }
  await audit({ actorId: u.id, action: "payroll.calculate", entityType: "PayrollStatement", entityId: month, metadata: { created, refreshed, skipped } });
  return { ok: true, created, refreshed, skipped, noConfig };
}

// ---------------------------------------------------------------- adjustments (DRAFT only)
async function refreshTotals(statementId: string) {
  const st = await db.payrollStatement.findUniqueOrThrow({ where: { id: statementId }, include: { adjustments: true } });
  const adj = st.adjustments.reduce((n, a) => n + a.amount, 0);
  const t = totalFrom(st, adj);
  let snap: Record<string, unknown> = {}; try { snap = JSON.parse(st.snapshot); } catch { /* keep empty */ }
  await db.payrollStatement.update({ where: { id: statementId }, data: { adjustmentsTotal: adj, total: t.total, snapshot: JSON.stringify({ ...snap, rawTotal: t.rawTotal, negative: t.negative }) } });
}
export async function addAdjustment(u: U, statementId: string, amount: number, reason: string): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const r = clean(reason, 200);
  if (r.length < 3) return { ok: false, code: "reasonRequired" };
  if (!Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 1_000_000_000) return { ok: false, code: "amountInvalid" };
  const st = await db.payrollStatement.findUnique({ where: { id: statementId } });
  if (!st) return { ok: false, code: "notFound" };
  if (!canDo(st.status, "adjust")) return { ok: false, code: "wrongStatus" };
  await db.$transaction(async (tx) => {
    const a = await tx.payrollAdjustment.create({ data: { statementId, amount, reason: r, createdById: u.id } });
    await audit({ actorId: u.id, action: "payroll.adjustment.add", entityType: "PayrollStatement", entityId: statementId, metadata: { amount, reason: r, adjustmentId: a.id } }, tx);
  });
  await refreshTotals(statementId);
  return { ok: true };
}
export async function removeAdjustment(u: U, adjustmentId: string): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const a = await db.payrollAdjustment.findUnique({ where: { id: adjustmentId }, include: { statement: true } });
  if (!a) return { ok: false, code: "notFound" };
  if (!canDo(a.statement.status, "adjust")) return { ok: false, code: "wrongStatus" };
  await db.$transaction(async (tx) => {
    await tx.payrollAdjustment.delete({ where: { id: adjustmentId } });
    await audit({ actorId: u.id, action: "payroll.adjustment.remove", entityType: "PayrollStatement", entityId: a.statementId, metadata: { amount: a.amount, reason: a.reason } }, tx);
  });
  await refreshTotals(a.statementId);
  return { ok: true };
}

// ---------------------------------------------------------------- status changes
export async function approve(u: U, id: string, now: Date): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const st = await db.payrollStatement.findUnique({ where: { id } });
  if (!st) return { ok: false, code: "notFound" };
  if (!canDo(st.status, "approve")) return { ok: false, code: "wrongStatus" };
  const done = await db.$transaction(async (tx) => {
    const r = await tx.payrollStatement.updateMany({ where: { id, status: "DRAFT" }, data: { status: NEXT_STATUS.approve!, approvedAt: now, approvedById: u.id } });
    if (r.count) await audit({ actorId: u.id, action: "payroll.approve", entityType: "PayrollStatement", entityId: id, metadata: { month: st.periodMonth, total: st.total } }, tx);
    return r.count;
  });
  if (done) await notify(st.teacherId, "PAYROLL_APPROVED", { month: st.periodMonth, id });
  return done ? { ok: true } : { ok: false, code: "wrongStatus" };
}
export async function unapprove(u: U, id: string, reason: string): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const r = clean(reason, 200);
  if (r.length < 3) return { ok: false, code: "reasonRequired" };
  const st = await db.payrollStatement.findUnique({ where: { id } });
  if (!st) return { ok: false, code: "notFound" };
  if (!canDo(st.status, "unapprove")) return { ok: false, code: "wrongStatus" };
  await db.$transaction(async (tx) => {
    await tx.payrollStatement.update({ where: { id }, data: { status: NEXT_STATUS.unapprove!, approvedAt: null, approvedById: null } });
    await audit({ actorId: u.id, action: "payroll.unapprove", entityType: "PayrollStatement", entityId: id, metadata: { month: st.periodMonth, reason: r } }, tx);
  });
  return { ok: true };
}
/** APPROVED -> PAID and, in the same transaction, an ACTIVE expense in the system "Salaries" category linked to the statement. Idempotent. */
export async function markPaid(u: U, id: string, input: { date: string; method: string; note: string }, today: string, now: Date): Promise<{ ok: true; duplicate: boolean } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, code: "dateInvalid" };
  if (input.date > today) return { ok: false, code: "dateFuture" };
  if (!(EXPENSE_METHODS as readonly string[]).includes(input.method)) return { ok: false, code: "methodInvalid" };
  const st = await db.payrollStatement.findUnique({ where: { id }, include: { teacher: { select: { fullName: true } } } });
  if (!st) return { ok: false, code: "notFound" };
  if (st.status === "PAID") return { ok: true, duplicate: true };
  if (!canDo(st.status, "pay")) return { ok: false, code: "wrongStatus" };
  if (st.total <= 0) return { ok: false, code: "nothingToPay" };
  const catId = await salariesCategoryId();
  const done = await db.$transaction(async (tx) => {
    const claim = await tx.payrollStatement.updateMany({ where: { id, status: "APPROVED" }, data: { status: NEXT_STATUS.pay!, paidAt: now, paidById: u.id, payoutDate: input.date, payoutMethod: input.method, payoutNote: clean(input.note, 300) } });
    if (claim.count === 0) return false; // somebody paid it a moment ago
    const e = await tx.expense.create({ data: { date: input.date, amount: st.total, categoryId: catId, payee: st.teacher.fullName, method: input.method, note: clean(input.note, 300) || `Payroll ${st.periodMonth}`, createdById: u.id, payrollStatementId: id, idempotencyKey: `payroll:${id}:${now.getTime()}` } });
    await tx.payrollStatement.update({ where: { id }, data: { expenseId: e.id } });
    await audit({ actorId: u.id, action: "payroll.pay", entityType: "PayrollStatement", entityId: id, metadata: { month: st.periodMonth, amount: st.total, method: input.method, expenseId: e.id } }, tx);
    return true;
  });
  if (!done) return { ok: true, duplicate: true };
  await notify(st.teacherId, "PAYROLL_PAID", { month: st.periodMonth, id });
  return { ok: true, duplicate: false };
}
/** Voids the payout (mandatory reason): the linked expense is voided and the statement goes back to APPROVED. */
export async function voidPayout(u: U, id: string, reason: string): Promise<{ ok: true } | PayErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const r = clean(reason, 300);
  if (r.length < 3) return { ok: false, code: "reasonRequired" };
  const st = await db.payrollStatement.findUnique({ where: { id } });
  if (!st) return { ok: false, code: "notFound" };
  if (!canDo(st.status, "voidPayout")) return { ok: false, code: "wrongStatus" };
  await db.$transaction(async (tx) => {
    if (st.expenseId) await tx.expense.update({ where: { id: st.expenseId }, data: { status: "VOIDED", voidReason: `Payout voided: ${r}`, voidedAt: new Date(), voidedById: u.id, payrollStatementId: null } }); // unlink so a new payout can create a fresh expense
    await tx.payrollStatement.update({ where: { id }, data: { status: NEXT_STATUS.voidPayout!, paidAt: null, paidById: null, payoutDate: null, payoutMethod: null, payoutNote: null, expenseId: null } });
    await audit({ actorId: u.id, action: "payroll.payout.void", entityType: "PayrollStatement", entityId: id, metadata: { month: st.periodMonth, amount: st.total, reason: r, expenseId: st.expenseId } }, tx);
  });
  return { ok: true };
}

// ---------------------------------------------------------------- views
const parse = (s: string) => { try { return JSON.parse(s) as { lines?: { groupId: string; name: string; collected: number; lessons: number }[]; rawTotal?: number; negative?: boolean; configFrom?: string | null } } catch { return {}; } };
export interface StatementView {
  id: string; teacherId: string; teacher: string; month: string; status: string; fixedAmount: number; collectedBase: number; percentBps: number; percentAmount: number; lessonsCount: number; perLessonRate: number; lessonsAmount: number;
  adjustmentsTotal: number; total: number; negative: boolean; rawTotal: number; lines: { groupId: string; name: string; collected: number; lessons: number }[]; adjustments: { id: string; amount: number; reason: string }[];
  approvedAt: string | null; paidAt: string | null; payoutDate: string | null; payoutMethod: string | null; payoutNote: string | null; expenseId: string | null;
}
type Row = Awaited<ReturnType<typeof loadRow>>;
const loadRow = (where: object) => db.payrollStatement.findFirst({ where, include: { teacher: { select: { fullName: true } }, adjustments: { orderBy: { createdAt: "asc" } } } });
const view = (r: NonNullable<Row>): StatementView => { const s = parse(r.snapshot); return { id: r.id, teacherId: r.teacherId, teacher: r.teacher.fullName, month: r.periodMonth, status: r.status, fixedAmount: r.fixedAmount, collectedBase: r.collectedBase, percentBps: r.percentBps, percentAmount: r.percentAmount, lessonsCount: r.lessonsCount, perLessonRate: r.perLessonRate, lessonsAmount: r.lessonsAmount, adjustmentsTotal: r.adjustmentsTotal, total: r.total, negative: !!s.negative, rawTotal: s.rawTotal ?? r.total, lines: s.lines ?? [], adjustments: r.adjustments.map((a) => ({ id: a.id, amount: a.amount, reason: a.reason })), approvedAt: r.approvedAt?.toISOString() ?? null, paidAt: r.paidAt?.toISOString() ?? null, payoutDate: r.payoutDate, payoutMethod: r.payoutMethod, payoutNote: r.payoutNote, expenseId: r.expenseId }; };

/** Admin: every active teacher for the month with their statement (or none). */
export async function payrollOverview(u: U, month: string) {
  if (!admin(u) || !isMonth(month)) return null;
  const [teachers, statements] = await Promise.all([
    db.user.findMany({ where: { role: "TEACHER", status: "ACTIVE" }, orderBy: { nameSearch: "asc" }, select: { id: true, fullName: true, payConfigs: { select: { effectiveFrom: true, fixedAmount: true, percentBps: true, perLessonRate: true } } } }),
    db.payrollStatement.findMany({ where: { periodMonth: month }, include: { teacher: { select: { fullName: true } }, adjustments: true } }),
  ]);
  const rows = teachers.map((t) => { const st = statements.find((s) => s.teacherId === t.id); return { teacherId: t.id, teacher: t.fullName, hasConfig: configInForce(t.payConfigs.map(asConfig), month) !== null, statement: st ? { id: st.id, status: st.status, total: st.total, negative: (parse(st.snapshot).negative ?? false) } : null }; });
  const sum = (f: (s: (typeof statements)[number]) => boolean) => statements.filter(f).reduce((n, s) => n + s.total, 0);
  return { rows, totals: { all: sum(() => true), draft: sum((s) => s.status === "DRAFT"), approved: sum((s) => s.status === "APPROVED"), paid: sum((s) => s.status === "PAID") } };
}
export async function statementForAdmin(u: U, id: string) { if (!admin(u)) return null; const r = await loadRow({ id }); return r ? view(r) : null; }
/** A teacher reads only their OWN statement, and only when it is APPROVED or PAID. Anything else looks like "not found". */
export async function statementForTeacher(u: U, id: string) {
  const r = await loadRow({ id });
  if (!r || !can(u, "payroll:readOwn", { id: r.teacherId, statementStatus: r.status })) return u.role === "ADMIN" && r ? view(r) : null;
  return view(r);
}
export async function myStatements(u: U) {
  if (u.role !== "TEACHER") return [];
  const rows = await db.payrollStatement.findMany({ where: { teacherId: u.id, status: { in: ["APPROVED", "PAID"] } }, orderBy: { periodMonth: "desc" }, include: { teacher: { select: { fullName: true } }, adjustments: { orderBy: { createdAt: "asc" } } } });
  return rows.filter((r) => teacherMaySee(r.status) && can(u, "payroll:readOwn", { id: r.teacherId, statementStatus: r.status })).map(view);
}
export async function statementsForExport(u: U, month: string) {
  if (!admin(u) || !isMonth(month)) return null;
  const rows = await db.payrollStatement.findMany({ where: { periodMonth: month }, orderBy: { teacher: { nameSearch: "asc" } }, include: { teacher: { select: { fullName: true } }, adjustments: true } });
  return rows.map((r) => view({ ...r } as never));
}
