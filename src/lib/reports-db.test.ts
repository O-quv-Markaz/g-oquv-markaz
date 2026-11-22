import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const file = path.join(os.tmpdir(), `reports-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db, R: typeof import("./report-db"), AT: typeof import("./attention"), AU: typeof import("./audit-db"), AD: typeof import("./audit");
let n = 0;
const mk = (role: string, name: string, extra: Record<string, unknown> = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99890900${String(++n).padStart(4, "0")}`, passwordHash: "x", ...extra } });
const actor = (u: { id: string; role: string }) => ({ id: u.id, role: u.role as "ADMIN" | "TEACHER" | "STUDENT" });
let admin: any, t1: any, t2: any, g1: any, g2: any, a: any, b: any, c: any;
const NOW = new Date("2027-03-31T10:00:00Z");
const F = { from: "2027-03-01", to: "2027-03-31" };
const sec = (r: any, id: string) => r.sections.find((s: any) => s.id === id);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; R = await import("./report-db"); AT = await import("./attention"); AU = await import("./audit-db"); AD = await import("./audit");
  admin = await mk("ADMIN", "Admin"); t1 = await mk("TEACHER", "Teacher One"); t2 = await mk("TEACHER", "Teacher Two");
  g1 = await db.group.create({ data: { name: "G1", level: "A1", capacity: 1, teacherId: t1.id, startDate: new Date("2027-01-01T00:00:00Z"), schedule: { create: [{ weekday: 3, startTime: "10:00", endTime: "11:00" }] } }, include: { schedule: true } });
  g2 = await db.group.create({ data: { name: "G2", level: "B1", capacity: 10, teacherId: t2.id, startDate: new Date("2027-01-01T00:00:00Z"), schedule: { create: [{ weekday: 3, startTime: "15:00", endTime: "16:00" }] } }, include: { schedule: true } });
  a = await mk("STUDENT", "Anna A"); b = await mk("STUDENT", "Boris B"); c = await mk("STUDENT", "Cara C");
  for (const [s, g] of [[a, g1], [b, g1], [c, g2]] as const) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id } });
  const rec = (s: any, g: any, date: string, status: string, late = 0, extra: object = {}) => db.attendance.create({ data: { studentId: s.id, groupId: g.id, scheduleId: g.schedule[0].id, lessonDate: date, startTime: g.schedule[0].startTime, endTime: "11:00", status, lateMinutes: late, source: "QR", ...extra } });
  // Anna: P P A A A ; Boris: P P P P late ; Cara (G2): A P
  for (const [d, st] of [["2027-03-03", "PRESENT"], ["2027-03-10", "PRESENT"], ["2027-03-17", "ABSENT"], ["2027-03-24", "ABSENT"], ["2027-03-31", "ABSENT"]] as const) await rec(a, g1, d, st);
  for (const [d, st, late] of [["2027-03-03", "PRESENT", 0], ["2027-03-10", "PRESENT", 10], ["2027-03-17", "PRESENT", 0], ["2027-03-24", "PRESENT", 20], ["2027-03-31", "PRESENT", 0]] as const) await rec(b, g1, d, st, late);
  await rec(c, g2, "2027-03-03", "ABSENT"); await rec(c, g2, "2027-03-10", "PRESENT");
  // payments: one just before and one just after Tashkent midnight of 1 April; a voided one
  const inv = await db.invoice.create({ data: { enrollmentId: (await db.enrollment.findFirstOrThrow({ where: { studentId: a.id } })).id, studentId: a.id, groupId: g1.id, periodStart: "2027-03-01", periodEnd: "2027-03-31", dueDate: "2027-03-01", amount: 500000, originalAmount: 500000, paidAmount: 200000, status: "PARTIAL" } });
  const pay = (at: string, amount: number, method: string, no: number, status = "ACTIVE") => db.payment.create({ data: { studentId: a.id, amount, method, paidAt: new Date(at), receivedById: admin.id, receiptNo: no, status } });
  const p1 = await pay("2027-03-31T18:59:00Z", 200000, "CASH", 1); await db.paymentAllocation.create({ data: { paymentId: p1.id, invoiceId: inv.id, amount: 200000 } });
  await pay("2027-03-31T19:00:00Z", 70000, "CARD", 2); // 1 April 00:00 in Tashkent: prepayment credit, not in March
  await pay("2027-03-10T10:00:00Z", 999999, "CASH", 3, "VOIDED");
  await db.invoice.create({ data: { enrollmentId: (await db.enrollment.findFirstOrThrow({ where: { studentId: b.id } })).id, studentId: b.id, groupId: g1.id, periodStart: "2027-01-01", periodEnd: "2027-01-31", dueDate: "2027-01-01", amount: 400000, originalAmount: 400000, paidAmount: 0, status: "UNPAID" } });
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("report authorization and scope", () => {
  it("finance is admin only; a teacher gets attendance, students and learning for their OWN groups", async () => {
    expect(await R.buildReport(actor(t1), "finance", F, NOW)).toBeNull();
    expect(await R.buildReport(actor(a), "attendance", F, NOW)).toBeNull();
    expect(await R.buildReport(actor(admin), "finance", F, NOW)).not.toBeNull();
    const att = await R.buildReport(actor(t1), "attendance", F, NOW);
    expect(sec(att, "attByGroup").rows.map((r: any) => r.group)).toEqual(["G1"]); // never G2
    expect(JSON.stringify(att)).not.toContain("Cara");
    // a teacher cannot widen the scope with a foreign group id
    expect(sec(await R.buildReport(actor(t1), "attendance", { ...F, groupId: g2.id }, NOW), "attByGroup").rows).toEqual([]);
    expect((await R.buildReport(actor(t1), "students", F, NOW))!.sections.length).toBeGreaterThan(0);
    expect(await R.buildReport(actor(t1), "learning", F, NOW)).not.toBeNull();
  });
});

describe("attendance report", () => {
  it("rate by group, lowest students, 3+ absence streaks, lateness, teachers", async () => {
    const r = (await R.buildReport(actor(admin), "attendance", F, NOW))!;
    const g1row = sec(r, "attByGroup").rows.find((x: any) => x.group === "G1");
    expect(g1row).toMatchObject({ lessons: 5, present: 7, absent: 3, rate: 70 });
    expect(sec(r, "attLowest").rows[0]).toMatchObject({ student: "Anna A", rate: 40 });
    expect(sec(r, "attStreaks").rows).toEqual([expect.objectContaining({ student: "Anna A", run: 3 })]);
    expect(sec(r, "attLate").rows.find((x: any) => x.group === "G1").minutes).toBe(15);
    expect(sec(r, "attByTeacher").rows.map((x: any) => x.teacher).sort()).toEqual(["Teacher One", "Teacher Two"]);
    expect(sec(r, "attByWeekday").rows.find((x: any) => x.weekday === 3)).toMatchObject({ records: 12 });
    expect(sec(r, "attBySlot").rows.map((x: any) => x.slot)).toEqual(["10:00", "15:00"]);
  });
  it("lessons held vs cancelled counts holidays", async () => {
    await db.holiday.create({ data: { name: "H", startDate: "2027-03-14", endDate: "2027-03-14", createdById: admin.id } }); // a Sunday: no lessons
    await db.holiday.create({ data: { name: "Break", startDate: "2027-03-15", endDate: "2027-03-21", createdById: admin.id } }); // contains Wed 17 March
    const r = (await R.buildReport(actor(t1), "attendance", F, NOW))!;
    expect(sec(r, "attByTeacher").rows[0]).toMatchObject({ teacher: "Teacher One", cancelled: 1 });
  });
});

describe("finance report", () => {
  it("collected per month on Tashkent boundaries, by method, expected vs collected, aging, credit", async () => {
    const r = (await R.buildReport(actor(admin), "finance", { from: "2027-03-01", to: "2027-04-30" }, NOW))!;
    const months = sec(r, "finMonth").rows;
    expect(months).toEqual([{ month: "2027-03", amount: 200000 }, { month: "2027-04", amount: 70000 }]); // 19:00 UTC is already April in Tashkent; voided ignored
    expect(sec(r, "finMethod").rows.find((x: any) => x.method === "CASH").amount).toBe(200000);
    expect(sec(r, "finExpected").rows[0]).toMatchObject({ month: "2027-03", expected: 500000, collected: 200000, percent: 40 });
    const aging = sec(r, "finAging").rows;
    expect(aging.find((x: any) => x.bucket === "1-7")).toMatchObject({ amount: 0 });
    expect(aging.find((x: any) => x.bucket === "8-30")).toMatchObject({ amount: 300000, students: 1 }); // Anna: due 1 March, 30 days
    expect(aging.find((x: any) => x.bucket === "31+")).toMatchObject({ amount: 400000, students: 1 }); // Boris: due 1 January
    expect(sec(r, "finDebtors").rows[0]).toMatchObject({ student: "Boris B", amount: 400000 });
    expect(sec(r, "finTotals").rows.find((x: any) => x.metric === "credit").amount).toBe(70000); // the April payment is not allocated to an invoice
  });
  it("filtering by group or teacher narrows the money to that group's invoices", async () => {
    const r = (await R.buildReport(actor(admin), "finance", { from: "2027-03-01", to: "2027-04-30", groupId: g2.id }, NOW))!;
    expect(sec(r, "finMonth").rows.every((x: any) => x.amount === 0)).toBe(true);
    expect(sec(r, "finDebtors").rows).toEqual([]);
  });
});

describe("students and learning reports", () => {
  it("students without a group, levels, statuses; a teacher sees only their students", async () => {
    await mk("STUDENT", "Dina Nogroup");
    const r = (await R.buildReport(actor(admin), "students", F, NOW))!;
    expect(sec(r, "stuNoGroup").rows.map((x: any) => x.student)).toEqual(["Dina Nogroup"]);
    expect(sec(r, "stuLevel").rows).toEqual([{ level: "A1", count: 2 }, { level: "B1", count: 1 }]);
    expect(sec(r, "stuStatus").rows.find((x: any) => x.status === "ACTIVE").count).toBe(4);
    const tr = (await R.buildReport(actor(t2), "students", F, NOW))!;
    expect(sec(tr, "stuStatus").rows.find((x: any) => x.status === "ACTIVE").count).toBe(1);
    expect(JSON.stringify(tr)).not.toContain("Anna");
  });
  it("learning totals use real study minutes", async () => {
    await db.studyActivity.create({ data: { userId: a.id, date: "2027-03-05", seconds: 1800 } });
    const r = (await R.buildReport(actor(admin), "learning", F, NOW))!;
    expect(sec(r, "lrnTotals").rows.find((x: any) => x.metric === "studyMinutes").value).toBe(30);
    expect(sec(r, "lrnActive").rows[0]).toMatchObject({ student: "Anna A", minutes: 30 });
  });
});

describe("needs attention card", () => {
  it("counts for the admin (center) and the teacher (own groups only)", async () => {
    const q = await db.quiz.create({ data: { title: "Q", status: "PUBLISHED", createdById: t1.id, closesAt: new Date(NOW.getTime() + 2 * 86400000) } });
    await db.quiz.create({ data: { title: "Q far", status: "PUBLISHED", createdById: t1.id, closesAt: new Date(NOW.getTime() + 9 * 86400000) } });
    await db.announcement.create({ data: { title: "S", body: "b", status: "PUBLISHED", publishAt: new Date(NOW.getTime() + 86400000), createdById: t2.id } });
    await db.announcement.create({ data: { title: "Live", body: "b", status: "PUBLISHED", publishAt: new Date(NOW.getTime() - 86400000), notifiedAt: NOW, createdById: t2.id } });
    await db.attendance.updateMany({ where: { studentId: c.id, lessonDate: "2027-03-03" }, data: { checkInReviewStatus: "PENDING" } }); // Cara is in G2 (teacher two)
    void q;
    const get = (items: any[], k: string) => items.find((i) => i.key === k)?.count;
    const admin_ = await AT.attentionItems(actor(admin), NOW);
    expect(get(admin_, "overdue")).toBe(2); // Anna (March, past the grace days) and Boris
    expect(get(admin_, "flagged")).toBe(1); expect(get(admin_, "noGroup")).toBe(1); expect(get(admin_, "overCapacity")).toBe(1); // G1: capacity 1, 2 students
    expect(get(admin_, "quizzesClosing")).toBe(1); expect(get(admin_, "announcementsScheduled")).toBe(1);
    const one = await AT.attentionItems(actor(t1), NOW);
    expect(get(one, "flagged")).toBe(0); expect(get(one, "noGroup")).toBeUndefined(); expect(get(one, "overCapacity")).toBe(1); expect(get(one, "quizzesClosing")).toBe(1); expect(get(one, "announcementsScheduled")).toBe(0);
    const two = await AT.attentionItems(actor(t2), NOW);
    expect(get(two, "flagged")).toBe(1); expect(get(two, "overCapacity")).toBe(0); expect(get(two, "announcementsScheduled")).toBe(1);
    expect(await AT.attentionItems(actor(a), NOW)).toEqual([]);
  });
});

describe("audit log", () => {
  it("never stores secrets and filters by actor, action, entity, dates and text", async () => {
    await AD.audit({ actorId: admin.id, action: "center.update", entityType: "CenterProfile", entityId: "main", metadata: { fields: ["name"], password: "hunter2", tempPassword: "abc" } });
    await AD.audit({ actorId: t1.id, action: "quiz.publish", entityType: "Quiz", entityId: "q1", metadata: { audience: "GROUPS" } });
    const raw = await db.auditLog.findFirstOrThrow({ where: { action: "center.update" } });
    expect(raw.metadata).not.toMatch(/hunter2|abc"/); expect(raw.metadata).toContain("[redacted]");
    expect((await AU.listAudit({ actor: t1.id })).rows.map((r) => r.action)).toEqual(["quiz.publish"]);
    expect((await AU.listAudit({ action: "center.update" })).total).toBe(1);
    expect((await AU.listAudit({ entityType: "Quiz" })).total).toBe(1);
    expect((await AU.listAudit({ q: "GROUPS" })).total).toBe(1);
    expect((await AU.listAudit({ q: "teacher one" })).total).toBe(1); // by actor name
    expect((await AU.listAudit({ from: "2000-01-01", to: "2000-01-02" })).total).toBe(0);
    expect((await AU.listAudit({ from: "2000-01-01" })).total).toBeGreaterThanOrEqual(2);
    expect(JSON.stringify((await AU.listAudit({})).rows)).not.toContain("hunter2");
    const ex = await AU.auditRowsForExport({}, 1);
    expect(ex.truncated).toBe(true); expect(ex.rows).toHaveLength(1);
  });
});
