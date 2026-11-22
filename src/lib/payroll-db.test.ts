import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const file = path.join(os.tmpdir(), `payroll-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db, P: typeof import("./payroll-db"), X: typeof import("./expense-db"), A: typeof import("./accounting-db");
let n = 0;
const mk = (role: string, name: string) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99890950${String(++n).padStart(4, "0")}`, passwordHash: "x" } });
const actor = (u: { id: string; role: string }) => ({ id: u.id, role: u.role as "ADMIN" | "TEACHER" | "STUDENT" });
let admin: any, t1: any, t2: any, s1: any, g1: any, g2: any, inv1: any, inv2: any;
const NOW = new Date("2027-04-05T08:00:00Z"), TODAY = "2027-04-05", M = "2027-03";
// March 2027: Mondays 1, 8, 15, 22, 29 (10:00-11:00)
const stmt = (teacherId: string, month = M) => db.payrollStatement.findUniqueOrThrow({ where: { teacherId_periodMonth: { teacherId, periodMonth: month } } });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; P = await import("./payroll-db"); X = await import("./expense-db"); A = await import("./accounting-db");
  admin = await mk("ADMIN", "Admin"); t1 = await mk("TEACHER", "Teacher One"); t2 = await mk("TEACHER", "Teacher Two"); s1 = await mk("STUDENT", "Student");
  const mkGroup = (name: string, teacherId: string) => db.group.create({ data: { name, teacherId, startDate: new Date("2027-01-01T00:00:00Z"), schedule: { create: [{ weekday: 1, startTime: "10:00", endTime: "11:00" }] } }, include: { schedule: true } });
  g1 = await mkGroup("G1", t1.id); g2 = await mkGroup("G2", t2.id);
  const enr = (g: any) => db.enrollment.create({ data: { studentId: s1.id, groupId: g.id } });
  const e1 = await enr(g1), e2 = await enr(g2);
  const mkInv = (e: any, g: any) => db.invoice.create({ data: { enrollmentId: e.id, studentId: s1.id, groupId: g.id, periodStart: "2027-03-01", periodEnd: "2027-03-31", dueDate: "2027-03-01", amount: 1_000_000, originalAmount: 1_000_000, paidAmount: 0 } });
  inv1 = await mkInv(e1, g1); inv2 = await mkInv(e2, g2);
  let no = 0;
  const pay = async (at: string, inv: any, amount: number, status = "ACTIVE") => { const p = await db.payment.create({ data: { studentId: s1.id, amount, method: "CASH", paidAt: new Date(at), receivedById: admin.id, receiptNo: ++no, status } }); await db.paymentAllocation.create({ data: { paymentId: p.id, invoiceId: inv.id, amount } }); return p; };
  await pay("2027-03-05T10:00:00Z", inv1, 600_000);
  await pay("2027-03-31T18:59:00Z", inv1, 400_000); // 23:59 on 31 March in Tashkent: in March
  await pay("2027-03-31T19:00:00Z", inv1, 70_000); // 00:00 on 1 April: April
  await pay("2027-03-10T10:00:00Z", inv1, 999_999, "VOIDED"); // voided payments are excluded
  await pay("2027-03-06T10:00:00Z", inv2, 300_000); // another teacher's group
  await db.holiday.create({ data: { name: "H", startDate: "2027-03-15", endDate: "2027-03-15", createdById: admin.id } });
  await db.lessonException.create({ data: { groupId: g1.id, scheduleId: g1.schedule[0].id, lessonDate: "2027-03-22", type: "CANCELLED", reason: "sick", createdById: admin.id } });
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("pay configuration", () => {
  it("admin only; validated; effective-dated", async () => {
    expect(await P.addPayConfig(actor(t1), t1.id, { effectiveFrom: "2027-01-01", fixedAmount: 1, percentBps: null, perLessonRate: null })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await P.addPayConfig(actor(admin), t1.id, { effectiveFrom: "2027-01-01", fixedAmount: null, percentBps: null, perLessonRate: null })).toMatchObject({ ok: false, code: "nothingSet" });
    expect(await P.addPayConfig(actor(admin), t1.id, { effectiveFrom: "2027-01-01", fixedAmount: 1_000_000, percentBps: 1000, perLessonRate: 20_000 })).toEqual({ ok: true });
    expect(await P.addPayConfig(actor(admin), t1.id, { effectiveFrom: "2027-04-01", fixedAmount: 5_000_000, percentBps: null, perLessonRate: null })).toEqual({ ok: true }); // starts in April: does not affect March
    expect(await P.addPayConfig(actor(admin), t2.id, { effectiveFrom: "2027-01-01", fixedAmount: null, percentBps: 5000, perLessonRate: null })).toEqual({ ok: true });
    expect(await P.listPayConfigs(actor(t1), t1.id)).toBeNull();
    expect((await P.listPayConfigs(actor(admin), t1.id))!.map((c) => c.effectiveFrom)).toEqual(["2027-04-01", "2027-01-01"]);
  });
});

describe("calculation", () => {
  it("only admin, valid and not-future months", async () => {
    expect(await P.calculateMonth(actor(t1), M, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await P.calculateMonth(actor(admin), "2027-3", NOW)).toMatchObject({ code: "badMonth" });
    expect(await P.calculateMonth(actor(admin), "2027-05", NOW)).toMatchObject({ code: "futureMonth" });
  });
  it("fixed + percent of the teacher's groups only (voided and out-of-month excluded) + lessons (holiday and cancelled excluded)", async () => {
    expect(await P.calculateMonth(actor(admin), M, NOW)).toMatchObject({ ok: true, created: 2 });
    const s = await stmt(t1.id);
    // collected for G1 in March: 600000 + 400000 = 1,000,000 (not the voided one, not the 1 April one, not G2's money)
    expect(s).toMatchObject({ status: "DRAFT", fixedAmount: 1_000_000, collectedBase: 1_000_000, percentBps: 1000, percentAmount: 100_000 });
    // Mondays 1, 8, 15 (holiday), 22 (cancelled), 29 -> 3 lessons x 20,000
    expect(s).toMatchObject({ lessonsCount: 3, perLessonRate: 20_000, lessonsAmount: 60_000, total: 1_160_000 });
    const snap = JSON.parse(s.snapshot);
    expect(snap.lines).toEqual([{ groupId: g1.id, name: "G1", collected: 1_000_000, lessons: 3 }]);
    const s2 = await stmt(t2.id); expect(s2).toMatchObject({ collectedBase: 300_000, percentAmount: 150_000, total: 150_000, lessonsAmount: 0 });
  });
  it("recalculating a DRAFT refreshes it and keeps its adjustments; a teacher change of group moves the money and lessons", async () => {
    await db.group.update({ where: { id: g2.id }, data: { teacherId: t1.id } }); // Teacher One now teaches G2 as well
    await P.calculateMonth(actor(admin), M, NOW);
    expect(await stmt(t1.id)).toMatchObject({ collectedBase: 1_300_000, lessonsCount: 7, total: 1_000_000 + 130_000 + 140_000 }); // G2: 300k and 4 lessons (15th is a holiday)
    expect(await stmt(t2.id)).toMatchObject({ collectedBase: 0, lessonsCount: 0 });
    await db.group.update({ where: { id: g2.id }, data: { teacherId: t2.id } });
    await P.calculateMonth(actor(admin), M, NOW);
    expect((await stmt(t1.id)).total).toBe(1_160_000);
  });
  it("the configuration in force at the end of the month is used (April config for April)", async () => {
    expect(await P.calculateMonth(actor(admin), "2027-04", NOW)).toMatchObject({ ok: true });
    expect(await stmt(t1.id, "2027-04")).toMatchObject({ fixedAmount: 5_000_000, percentBps: 0, perLessonRate: 0, total: 5_000_000 });
  });
});

describe("adjustments, approval, payout", () => {
  let id = "";
  it("adjustments need a reason and are DRAFT only; totals follow; negative totals are clamped", async () => {
    id = (await stmt(t1.id)).id;
    expect(await P.addAdjustment(actor(admin), id, 100_000, "x")).toMatchObject({ code: "reasonRequired" });
    expect(await P.addAdjustment(actor(admin), id, 0, "no change")).toMatchObject({ code: "amountInvalid" });
    expect(await P.addAdjustment(actor(t1), id, 100_000, "bonus!!")).toMatchObject({ code: "forbidden" });
    expect(await P.addAdjustment(actor(admin), id, 200_000, "Extra workshop")).toEqual({ ok: true });
    expect(await P.addAdjustment(actor(admin), id, -50_000, "Late arrivals")).toEqual({ ok: true });
    expect(await stmt(t1.id)).toMatchObject({ adjustmentsTotal: 150_000, total: 1_310_000 });
    await P.addAdjustment(actor(admin), id, -5_000_000, "Big deduction");
    expect(await stmt(t1.id)).toMatchObject({ total: 0 }); expect(JSON.parse((await stmt(t1.id)).snapshot)).toMatchObject({ negative: true });
    const bad = (await db.payrollAdjustment.findFirstOrThrow({ where: { statementId: id, amount: -5_000_000 } })).id;
    expect(await P.removeAdjustment(actor(admin), bad)).toEqual({ ok: true });
    expect((await stmt(t1.id)).total).toBe(1_310_000);
  });
  it("a draft is invisible to the teacher; the numbers are frozen when approved", async () => {
    expect(await P.statementForTeacher(actor(t1), id)).toBeNull();
    expect(await P.myStatements(actor(t1))).toEqual([]);
    expect(await P.approve(actor(t1), id, NOW)).toMatchObject({ code: "forbidden" });
    expect(await P.approve(actor(admin), id, NOW)).toEqual({ ok: true });
    expect(await db.notification.count({ where: { userId: t1.id, type: "PAYROLL_APPROVED" } })).toBe(1);
    expect(await P.approve(actor(admin), id, NOW)).toMatchObject({ code: "wrongStatus" }); // already approved: no second notification
    expect(await P.addAdjustment(actor(admin), id, 1, "too late")).toMatchObject({ code: "wrongStatus" });
    await db.paymentAllocation.deleteMany({ where: { invoiceId: inv1.id } }); // money moves afterwards ...
    expect(await P.calculateMonth(actor(admin), M, NOW)).toMatchObject({ ok: true, skipped: 1 }); // ... but an approved statement is never recalculated
    expect((await stmt(t1.id)).total).toBe(1_310_000);
  });
  it("a teacher reads only their OWN statements, and only approved / paid ones", async () => {
    expect((await P.statementForTeacher(actor(t1), id))!.lines).toHaveLength(1);
    expect(await P.statementForTeacher(actor(t2), id)).toBeNull(); // someone else's
    const mine = await P.myStatements(actor(t1)); expect(mine.map((s) => s.month)).toEqual([M]);
    expect(await P.myStatements(actor(s1))).toEqual([]);
    expect(await P.statementForAdmin(actor(t1), id)).toBeNull(); expect(await P.payrollOverview(actor(t1), M)).toBeNull();
  });
  it("un-approve needs a reason and goes back to DRAFT (audited)", async () => {
    expect(await P.unapprove(actor(admin), id, "x")).toMatchObject({ code: "reasonRequired" });
    expect(await P.unapprove(actor(admin), id, "Wrong bonus")).toEqual({ ok: true });
    expect((await stmt(t1.id)).status).toBe("DRAFT"); expect(await db.auditLog.count({ where: { action: "payroll.unapprove", entityId: id } })).toBe(1);
    expect(await P.approve(actor(admin), id, NOW)).toEqual({ ok: true });
  });
  it("mark as paid: only from APPROVED, creates one linked ACTIVE Salaries expense, notifies, and is idempotent", async () => {
    const draft = (await stmt(t2.id)).id;
    expect(await P.markPaid(actor(admin), draft, { date: TODAY, method: "CASH", note: "" }, TODAY, NOW)).toMatchObject({ code: "wrongStatus" });
    expect(await P.markPaid(actor(admin), id, { date: "2027-04-06", method: "CASH", note: "" }, TODAY, NOW)).toMatchObject({ code: "dateFuture" });
    expect(await P.markPaid(actor(admin), id, { date: TODAY, method: "GOLD", note: "" }, TODAY, NOW)).toMatchObject({ code: "methodInvalid" });
    expect(await P.markPaid(actor(t1), id, { date: TODAY, method: "CASH", note: "" }, TODAY, NOW)).toMatchObject({ code: "forbidden" });
    const [a, b] = await Promise.all([P.markPaid(actor(admin), id, { date: TODAY, method: "BANK_TRANSFER", note: "March pay" }, TODAY, NOW), P.markPaid(actor(admin), id, { date: TODAY, method: "BANK_TRANSFER", note: "March pay" }, TODAY, NOW)]);
    expect([a, b].every((r) => r.ok)).toBe(true);
    const exps = await db.expense.findMany({ where: { payrollStatementId: id }, include: { category: true } });
    expect(exps).toHaveLength(1); // a double click / parallel call creates ONE expense
    expect(exps[0]).toMatchObject({ amount: 1_310_000, date: TODAY, method: "BANK_TRANSFER", payee: "Teacher One", status: "ACTIVE" }); expect(exps[0]!.category.key).toBe("salaries");
    expect(await stmt(t1.id)).toMatchObject({ status: "PAID", expenseId: exps[0]!.id, payoutMethod: "BANK_TRANSFER" });
    expect(await db.notification.count({ where: { userId: t1.id, type: "PAYROLL_PAID" } })).toBe(1);
    expect(await P.unapprove(actor(admin), id, "should not work")).toMatchObject({ code: "wrongStatus" });
    expect((await X.voidExpense(actor(admin), exps[0]!.id, "direct void")).ok).toBe(false); // payout is voided from payroll, not here
  });
  it("voiding the payout needs a reason, voids the expense and returns the statement to APPROVED; it can be paid again", async () => {
    expect(await P.voidPayout(actor(admin), id, "x")).toMatchObject({ code: "reasonRequired" });
    expect(await P.voidPayout(actor(t1), id, "mistake here")).toMatchObject({ code: "forbidden" });
    expect(await P.voidPayout(actor(admin), id, "Paid to the wrong account")).toEqual({ ok: true });
    expect(await stmt(t1.id)).toMatchObject({ status: "APPROVED", expenseId: null, paidAt: null });
    expect(await db.expense.count({ where: { payee: "Teacher One", status: "VOIDED", amount: 1_310_000 } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "payroll.payout.void", entityId: id } })).toBe(1);
    expect(await P.voidPayout(actor(admin), id, "again again")).toMatchObject({ code: "wrongStatus" });
    expect(await P.markPaid(actor(admin), id, { date: TODAY, method: "CASH", note: "" }, TODAY, new Date(NOW.getTime() + 60_000))).toMatchObject({ ok: true, duplicate: false });
    expect(await db.expense.count({ where: { payee: "Teacher One", status: "ACTIVE", amount: 1_310_000 } })).toBe(1);
  });
  it("a statement with nothing to pay cannot be paid", async () => {
    const s = await db.payrollStatement.create({ data: { teacherId: t2.id, periodMonth: "2027-02", status: "APPROVED", total: 0 } });
    expect(await P.markPaid(actor(admin), s.id, { date: TODAY, method: "CASH", note: "" }, TODAY, NOW)).toMatchObject({ code: "nothingToPay" });
  });
});

describe("expenses", () => {
  let cat = "";
  it("create: validated, no future dates, not in the system Salaries category, idempotent", async () => {
    cat = (await db.expenseCategory.findFirstOrThrow({ where: { key: "rent" } })).id;
    const base = { date: TODAY, amount: 2_500_000, categoryId: cat, payee: "Landlord", method: "CASH", note: "April rent", attachmentPath: null };
    expect(await X.createExpense(actor(t1), base, "k0", TODAY)).toMatchObject({ code: "forbidden" });
    expect(await X.createExpense(actor(admin), { ...base, date: "2027-04-06" }, "k1", TODAY)).toMatchObject({ code: "dateFuture" });
    expect(await X.createExpense(actor(admin), { ...base, amount: 0 }, "k1", TODAY)).toMatchObject({ code: "amountInvalid" });
    const sal = (await db.expenseCategory.findFirstOrThrow({ where: { key: "salaries" } })).id;
    expect(await X.createExpense(actor(admin), { ...base, categoryId: sal }, "k1", TODAY)).toMatchObject({ code: "systemCategory" });
    expect(await X.createExpense(actor(admin), { ...base, attachmentPath: "expenses/../../etc/passwd" }, "k1", TODAY)).toMatchObject({ code: "badFile" });
    const a = await X.createExpense(actor(admin), base, "dup-key", TODAY), b = await X.createExpense(actor(admin), base, "dup-key", TODAY);
    expect(a).toMatchObject({ ok: true, duplicate: false }); expect(b).toMatchObject({ ok: true, duplicate: true });
    expect(await db.expense.count({ where: { idempotencyKey: "dup-key" } })).toBe(1);
  });
  it("edit: only note, category, payee and attachment (amount and date stay); void needs a reason; never deleted", async () => {
    const e = await db.expense.findFirstOrThrow({ where: { idempotencyKey: "dup-key" } });
    const other = (await db.expenseCategory.findFirstOrThrow({ where: { key: "utilities" } })).id;
    expect(await X.editExpense(actor(admin), e.id, { note: "edited", categoryId: other, payee: "Utility Co", attachmentPath: null })).toEqual({ ok: true });
    expect(await db.expense.findUniqueOrThrow({ where: { id: e.id } })).toMatchObject({ note: "edited", payee: "Utility Co", categoryId: other, amount: 2_500_000, date: TODAY });
    expect(await X.voidExpense(actor(admin), e.id, "")).toMatchObject({ code: "reasonRequired" });
    expect(await X.voidExpense(actor(t1), e.id, "not allowed")).toMatchObject({ code: "forbidden" });
    expect(await X.voidExpense(actor(admin), e.id, "Entered twice")).toEqual({ ok: true });
    expect(await X.voidExpense(actor(admin), e.id, "Entered twice")).toMatchObject({ code: "alreadyVoided" });
    expect(await X.editExpense(actor(admin), e.id, { note: "x", categoryId: other, payee: "x", attachmentPath: null })).toMatchObject({ code: "alreadyVoided" });
    expect(await db.expense.count({ where: { id: e.id, status: "VOIDED", voidReason: "Entered twice" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "expense.void", entityId: e.id } })).toBe(1);
  });
  it("categories: custom ones can be added and renamed, defaults and Salaries cannot be renamed / deactivated", async () => {
    expect(await X.createCategory(actor(t1), "Parking")).toMatchObject({ code: "forbidden" });
    const c = await X.createCategory(actor(admin), "  Parking  "); if (!c.ok) throw new Error("c");
    expect(await X.createCategory(actor(admin), "Parking")).toMatchObject({ code: "nameTaken" });
    expect(await X.renameCategory(actor(admin), c.id, "Car park")).toEqual({ ok: true });
    expect(await X.renameCategory(actor(admin), cat, "Renamed rent")).toMatchObject({ code: "systemCategory" });
    const sal = (await db.expenseCategory.findFirstOrThrow({ where: { key: "salaries" } })).id;
    expect(await X.setCategoryActive(actor(admin), sal, false)).toMatchObject({ code: "systemCategory" });
    expect(await X.setCategoryActive(actor(admin), c.id, false)).toEqual({ ok: true });
    expect(await X.createExpense(actor(admin), { date: TODAY, amount: 1000, categoryId: c.id, payee: "", method: "CASH", note: "", attachmentPath: null }, "k-in", TODAY)).toMatchObject({ code: "categoryInvalid" });
    expect((await db.expenseCategory.count({ where: { isDefault: true } }))).toBe(10);
  });
  it("lists and filters; totals count ACTIVE only; teachers cannot read", async () => {
    await X.createExpense(actor(admin), { date: "2027-03-02", amount: 100_000, categoryId: cat, payee: "Shop", method: "CARD", note: "markers", attachmentPath: null }, "l1", TODAY);
    expect(await X.listExpenses(actor(t1), {})).toBeNull();
    const all = (await X.listExpenses(actor(admin), {}))!;
    expect(all.totals.amount).toBe(1_310_000 + 100_000); // the paid salary + the shop expense; voided ones are not counted
    expect((await X.listExpenses(actor(admin), { q: "markers" }))!.rows).toHaveLength(1);
    expect((await X.listExpenses(actor(admin), { method: "CARD", from: "2027-03-01", to: "2027-03-31" }))!.totals.amount).toBe(100_000);
    expect((await X.listExpenses(actor(admin), { status: "VOIDED" }))!.rows.every((r) => r.status === "VOIDED")).toBe(true);
    expect(all.byCategory[0]!.key).toBe("salaries");
    expect(await X.expensesForExport(actor(t1), {}, 10)).toBeNull();
  });
  it("attachments: real type from the bytes, 5 MB, admin only", async () => {
    expect(X.sniffAttachment(Buffer.from("%PDF-1.4 hello"))).toBe("pdf"); expect(X.sniffAttachment(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe("jpg");
    expect(X.sniffAttachment(Buffer.from("MZ\x90\x00 exe bytes here"))).toBeNull();
    expect(await X.saveAttachment(actor(t1), Buffer.from("%PDF-1.4"))).toMatchObject({ code: "forbidden" });
    expect(await X.saveAttachment(actor(admin), Buffer.from("not a file at all, hello"))).toMatchObject({ code: "badFile" });
    expect(await X.saveAttachment(actor(admin), Buffer.concat([Buffer.from("%PDF-1.4"), Buffer.alloc(5 * 1024 * 1024)]))).toMatchObject({ code: "tooLarge" });
    const ok = await X.saveAttachment(actor(admin), Buffer.from("%PDF-1.4 tiny")); expect(ok.ok).toBe(true);
    if (ok.ok) fs.rmSync(path.join(process.env.STORAGE_DIR ?? "./storage", ok.key), { force: true });
  });
});

describe("profit and loss", () => {
  it("income (voided excluded) minus expenses incl. salaries; admin only", async () => {
    expect(await A.loadProfitAndLoss(actor(t1), "2027-04")).toBeNull();
    const m = (await A.loadProfitAndLoss(actor(admin), "2027-03"))!;
    expect(m.selected.income).toBe(600_000 + 400_000 + 300_000); // 1 April 00:00 payment (70k) is April; the voided one is out
    expect(m.selected.expenses).toBe(100_000); // the shop expense on 2 March
    expect(m.selected.net).toBe(1_200_000);
    const apr = (await A.loadProfitAndLoss(actor(admin), "2027-04"))!;
    expect(apr.selected).toMatchObject({ income: 70_000, expenses: 1_310_000 });
    expect(apr.selected.byCategory[0]).toMatchObject({ key: "salaries", amount: 1_310_000 });
    expect(apr.comparison.income.abs).toBe(70_000 - 1_300_000); expect(apr.series).toHaveLength(12);
  });
});
