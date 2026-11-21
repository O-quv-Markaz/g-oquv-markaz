import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** Money flows against a real (throw-away) SQLite database built from the migrations. */
const file = path.join(os.tmpdir(), `billing-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;

type Db = typeof import("./db")["db"];
let db: Db;
let B: typeof import("./billing-db");
let V: typeof import("./billing-views");
let adminId = "", n = 0;
const at = (iso: string) => new Date(`${iso}T09:00:00+05:00`);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL }, stdio: "pipe" });
  db = (await import("./db")).db;
  B = await import("./billing-db");
  V = await import("./billing-views");
  adminId = (await db.user.create({ data: { role: "ADMIN", fullName: "Test Admin", phone: "+998900000001", passwordHash: "x" } })).id;
});
afterAll(async () => { await db.$disconnect(); for (const s of ["", "-journal"]) fs.rmSync(file + s, { force: true }); });

async function setup(opts: { fee?: number; joined: string; override?: number | null; billingDay?: number | null }) {
  n++;
  const student = await db.user.create({ data: { role: "STUDENT", fullName: `Student ${n}`, phone: `+99890100${String(n).padStart(4, "0")}`, passwordHash: "x" } });
  const group = await db.group.create({ data: { name: `Group ${n}`, monthlyFee: opts.fee ?? 450_000, startDate: at("2025-12-01") } });
  const enrollment = await db.enrollment.create({ data: { studentId: student.id, groupId: group.id, joinedAt: at(opts.joined), monthlyFeeOverride: opts.override ?? null, billingDay: opts.billingDay ?? null } });
  return { student, group, enrollment };
}
const key = () => `key-${Math.random().toString(36).slice(2)}-${n++}`;
const pay = (studentId: string, amount: number, now: Date, k = key(), paidAt = now.toISOString()) =>
  B.recordPayment(adminId, now, { studentId, amount, method: "CASH", paidAt, idempotencyKey: k });

describe("invoice generation", () => {
  it("creates monthly invoices from joinedAt, with a fee snapshot, and is idempotent", async () => {
    const { student, group } = await setup({ joined: "2026-01-10" });
    const now = at("2026-03-12");
    const r1 = await B.ensureInvoices(now, { studentId: student.id });
    expect(r1.created).toBe(3);
    const inv = await db.invoice.findMany({ where: { studentId: student.id }, orderBy: { periodStart: "asc" } });
    expect(inv.map((i) => [i.periodStart, i.periodEnd, i.dueDate, i.amount])).toEqual([
      ["2026-01-10", "2026-02-09", "2026-01-10", 450_000], ["2026-02-10", "2026-03-09", "2026-02-10", 450_000], ["2026-03-10", "2026-04-09", "2026-03-10", 450_000],
    ]);
    expect((await B.ensureInvoices(now, { studentId: student.id })).created).toBe(0);
    // a later fee change affects only future invoices
    await db.group.update({ where: { id: group.id }, data: { monthlyFee: 500_000 } });
    await B.ensureInvoices(at("2026-04-08"), { studentId: student.id });
    const all = await db.invoice.findMany({ where: { studentId: student.id }, orderBy: { periodStart: "asc" } });
    expect(all.map((i) => i.amount)).toEqual([450_000, 450_000, 450_000, 500_000]);
  });
  it("uses the enrollment fee override and billing day; zero-fee groups are not billed", async () => {
    const o = await setup({ joined: "2026-01-10", override: 300_000 });
    await B.ensureInvoices(at("2026-01-10"), { studentId: o.student.id });
    expect((await db.invoice.findFirst({ where: { studentId: o.student.id } }))!.amount).toBe(300_000);
    const f = await setup({ joined: "2026-01-10", fee: 0 });
    expect((await B.ensureInvoices(at("2026-03-12"), { studentId: f.student.id })).created).toBe(0);
    const d = await setup({ joined: "2026-01-10", billingDay: 20 });
    await B.ensureInvoices(at("2026-04-01"), { studentId: d.student.id });
    expect((await db.invoice.findMany({ where: { studentId: d.student.id }, orderBy: { periodStart: "asc" } })).map((i) => i.periodStart)).toEqual(["2026-01-10", "2026-02-20", "2026-03-20"]);
  });
  it("stops when the student leaves and removes unpaid invoices generated ahead of time", async () => {
    const { student, enrollment } = await setup({ joined: "2026-01-10" });
    await B.ensureInvoices(at("2026-03-08"), { studentId: student.id }); // Mar 10 invoice exists already (due soon)
    expect(await db.invoice.count({ where: { studentId: student.id } })).toBe(3);
    await db.enrollment.update({ where: { id: enrollment.id }, data: { status: "LEFT", leftAt: at("2026-02-25") } });
    const r = await B.ensureInvoices(at("2026-06-01"), { studentId: student.id });
    expect(r.removed).toBe(1);
    expect((await db.invoice.findMany({ where: { studentId: student.id } })).map((i) => i.periodStart).sort()).toEqual(["2026-01-10", "2026-02-10"]);
  });
  it("tolerates concurrent generation without duplicates", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    await Promise.all(Array.from({ length: 5 }, () => B.ensureInvoices(at("2026-03-12"), { studentId: student.id })));
    expect(await db.invoice.count({ where: { studentId: student.id } })).toBe(3);
  });
});

describe("payments", () => {
  it("allocates oldest first, supports partial payments and statuses", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-03-12");
    const r = await pay(student.id, 300_000, now);
    expect(r.ok && r.payment.receiptNo).toBeGreaterThan(0);
    const b = await V.getStudentBilling(student.id, now);
    const byStart = Object.fromEntries(b.invoices.map((i) => [i.periodStart, i]));
    expect(byStart["2026-01-10"]!.paid).toBe(300_000);
    expect(byStart["2026-01-10"]!.status).toBe("OVERDUE"); // partial but past due + grace
    expect(byStart["2026-02-10"]!.status).toBe("OVERDUE");
    expect(byStart["2026-03-10"]!.status).toBe("UNPAID"); // due 2 days ago, still in grace
    expect(b.totalOutstanding).toBe(3 * 450_000 - 300_000);
    expect(b.credit).toBe(0);
  });
  it("a prepayment for several months leaves credit that is applied to later invoices", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-01-12");
    const r = await pay(student.id, 1_000_000, now);
    expect(r.ok && r.credit).toBe(550_000);
    const later = await V.getStudentBilling(student.id, at("2026-03-12"));
    expect(later.credit).toBe(0);
    expect(later.invoices.filter((i) => i.status === "PAID").length).toBe(2);
    expect(later.invoices.find((i) => i.periodStart === "2026-03-10")!.paid).toBe(100_000);
  });
  it("receipt numbers are unique and sequential under concurrency; the same key creates one payment", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-03-12");
    const many = await Promise.all(Array.from({ length: 6 }, () => pay(student.id, 10_000, now)));
    const nums = many.map((m) => (m.ok ? m.payment.receiptNo : -1)).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(6);
    expect(nums[5]! - nums[0]!).toBe(5);
    const k = key();
    const same = await Promise.all(Array.from({ length: 5 }, () => pay(student.id, 77_000, now, k)));
    expect(new Set(same.map((s) => (s.ok ? s.payment.id : "x"))).size).toBe(1);
    expect(same.filter((s) => s.ok && s.payment.duplicate).length).toBeGreaterThanOrEqual(4);
    expect(await db.payment.count({ where: { idempotencyKey: k } })).toBe(1);
  });
  it("rejects future dates and non-students", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-03-12");
    expect(await pay(student.id, 1000, now, key(), at("2026-03-14").toISOString())).toEqual({ ok: false, error: "futureDate" });
    expect(await pay(adminId, 1000, now)).toEqual({ ok: false, error: "notStudent" });
  });
  it("voiding keeps the payment, reverses the allocation, and is audited; adjusting an invoice is audited", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-01-12");
    const r = await pay(student.id, 450_000, now);
    if (!r.ok) throw new Error("setup");
    expect((await V.getStudentBilling(student.id, now)).invoices[0]!.status).toBe("PAID");
    expect(await B.voidPayment(adminId, now, r.payment.id, "entered twice")).toEqual({ ok: true });
    expect(await B.voidPayment(adminId, now, r.payment.id, "again")).toEqual({ ok: false, error: "alreadyVoid" });
    const after = await V.getStudentBilling(student.id, now);
    expect(after.invoices[0]!.paid).toBe(0);
    expect(after.credit).toBe(0);
    const kept = await db.payment.findUnique({ where: { id: r.payment.id } });
    expect(kept).toMatchObject({ status: "VOID", voidReason: "entered twice", voidedById: adminId });
    const inv = after.invoices[0]!;
    expect(await B.adjustInvoice(adminId, now, inv.id, 400_000, "discount for siblings")).toEqual({ ok: true });
    const adj = await db.invoice.findUnique({ where: { id: inv.id } });
    expect(adj).toMatchObject({ amount: 400_000, originalAmount: 450_000, adjustReason: "discount for siblings" });
    const logs = await db.auditLog.findMany({ where: { OR: [{ entityId: r.payment.id }, { entityId: inv.id }] }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.action).sort()).toEqual(["invoice.adjust", "payment.record", "payment.void"]);
    expect(JSON.parse(logs.find((l) => l.action === "invoice.adjust")!.metadata)).toMatchObject({ from: 450_000, to: 400_000, reason: "discount for siblings" });
  });
  it("a surplus after lowering an invoice flows to the next invoice or credit", async () => {
    const { student } = await setup({ joined: "2026-01-10" });
    const now = at("2026-02-12");
    await pay(student.id, 450_000, now);
    const inv = (await V.getStudentBilling(student.id, now)).invoices.find((i) => i.periodStart === "2026-01-10")!;
    await B.adjustInvoice(adminId, now, inv.id, 300_000, "partial month");
    const b = await V.getStudentBilling(student.id, now);
    expect(b.invoices.find((i) => i.periodStart === "2026-02-10")!.paid).toBe(150_000);
  });
});

describe("debtors and settings", () => {
  it("lists only students with an OVERDUE invoice; grace and due-soon settings apply; overdue never blocks anything", async () => {
    const { student } = await setup({ joined: "2026-02-01" });
    const base = at("2026-02-03");
    expect((await V.getDebtors(base)).some((d) => d.studentId === student.id)).toBe(false); // due Feb 1 + 3 grace = Feb 4
    expect((await V.getDebtors(at("2026-02-05"))).some((d) => d.studentId === student.id)).toBe(true);
    await db.setting.upsert({ where: { key: "graceDays" }, create: { key: "graceDays", value: "10" }, update: { value: "10" } });
    expect((await V.getDebtors(at("2026-02-05"))).some((d) => d.studentId === student.id)).toBe(false);
    await db.setting.delete({ where: { key: "graceDays" } });
    const row = (await V.getDebtors(at("2026-02-20"))).find((d) => d.studentId === student.id)!;
    expect(row.overdueAmount).toBe(450_000);
    expect(row.maxDaysOverdue).toBeGreaterThan(10);
  });
});
