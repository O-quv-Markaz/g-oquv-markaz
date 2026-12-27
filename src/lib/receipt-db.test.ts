import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestSchema } from "../test/test-db";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const testDb = createTestSchema("receipt");
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "rcp-"));
process.env.DATABASE_URL = testDb.url; process.env.STORAGE_DIR = storageDir; delete process.env.TELEGRAM_BOT_TOKEN;

type Db = typeof import("./db")["db"];
let db: Db, R: typeof import("./receipt-db");
const NOW = new Date("2027-04-05T08:00:00Z"); // 13:00 in Tashkent, Monday
let n = 0; const phone = () => `+99890970${String(++n).padStart(4, "0")}`;
const mk = (role: string, name: string) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phone(), passwordHash: bcrypt.hashSync("x", 4) } });
const who = (u: { id: string; role: string }) => ({ id: u.id, role: u.role });
let seq = 0;
/** a tiny but real PNG header with a unique tail, so two uploads differ in size */
const png = (extra = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40 + extra + ++seq)]);
const input = (studentId: string, extra: Record<string, unknown> = {}) => ({ studentId, amount: 400000, paidOn: "2027-04-05", forMonth: "2027-04", note: "", ...extra });
let admin: any, teacher: any, s1: any, s2: any, parent: any, stranger: any, g: any;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; R = await import("./receipt-db");
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher"); s1 = await mk("STUDENT", "Student One"); s2 = await mk("STUDENT", "Student Two");
  parent = await mk("PARENT", "Parent One"); stranger = await mk("PARENT", "Stranger");
  await db.parentStudent.create({ data: { parentId: parent.id, studentId: s1.id, relation: "MOTHER" } });
  g = await db.group.create({ data: { name: "G1", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 400000 } });
  await db.enrollment.create({ data: { studentId: s1.id, groupId: g.id } });
  await db.enrollment.create({ data: { studentId: s2.id, groupId: g.id } });
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); fs.rmSync(storageDir, { recursive: true, force: true }); });

describe("sending a receipt", () => {
  it("a student sends their own; the file is stored; the audit and the admin notification are written", async () => {
    const r = await R.submitReceipt(who(s1), input(s1.id), png(), "WEB", NOW);
    expect(r.ok).toBe(true); if (!r.ok) return;
    const row = await db.paymentReceipt.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ status: "PENDING", studentId: s1.id, submittedById: s1.id, amount: 400000, source: "WEB", mime: "image/png", paymentId: null });
    expect(fs.existsSync(path.join(storageDir, row.filePath))).toBe(true);
    expect(await db.auditLog.count({ where: { action: "receipt.submit", entityId: r.id, actorId: s1.id } })).toBe(1);
    expect(await db.notification.count({ where: { userId: admin.id, type: "RECEIPT_SUBMITTED" } })).toBe(1);
  });
  it("a parent sends for a linked child only; a stranger parent, another student and a teacher cannot", async () => {
    expect((await R.submitReceipt(who(parent), input(s1.id, { amount: 410000 }), png(), "WEB", NOW)).ok).toBe(true);
    expect(await R.submitReceipt(who(parent), input(s2.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" }); // not their child
    expect(await R.submitReceipt(who(stranger), input(s1.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await R.submitReceipt(who(s2), input(s1.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await R.submitReceipt(who(teacher), input(s1.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await R.submitReceipt(who(admin), input(s1.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" });
  });
  it("a disconnected parent can no longer send", async () => {
    const p2 = await mk("PARENT", "Gone"); await db.parentStudent.create({ data: { parentId: p2.id, studentId: s1.id, status: "DISCONNECTED" } });
    expect(await R.submitReceipt(who(p2), input(s1.id), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "forbidden" });
  });
  it("the file is judged by its bytes (an .exe renamed to a picture is refused), the size is limited and bad data is refused", async () => {
    expect(await R.submitReceipt(who(s2), input(s2.id), Buffer.from("MZ\u0090\u0000not a picture at all, just text bytes"), "WEB", NOW)).toMatchObject({ ok: false, code: "badFile" });
    expect(await R.submitReceipt(who(s2), input(s2.id), Buffer.concat([png(), Buffer.alloc(5 * 1024 * 1024)]), "WEB", NOW)).toMatchObject({ ok: false, code: "tooLarge" });
    expect(await R.submitReceipt(who(s2), input(s2.id, { amount: 10 }), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "invalid" });
    expect(await R.submitReceipt(who(s2), input(s2.id, { paidOn: "2027-04-09" }), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "futureDate" });
    expect((await R.submitReceipt(who(s2), input(s2.id, { amount: 500000 }), Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(30)]), "WEB", NOW)).ok).toBe(true); // a PDF is fine
  });
  it("the same receipt twice is refused; too many waiting ones are refused", async () => {
    const f = png(7);
    expect((await R.submitReceipt(who(s2), input(s2.id, { amount: 123000 }), f, "WEB", NOW)).ok).toBe(true);
    expect(await R.submitReceipt(who(s2), input(s2.id, { amount: 123000 }), f, "WEB", NOW)).toMatchObject({ ok: false, code: "duplicate" });
    const kid = await mk("STUDENT", "Spammer");
    for (let i = 0; i < 10; i++) expect((await R.submitReceipt(who(kid), input(kid.id, { amount: 10000 + i * 1000 }), png(), "WEB", NOW)).ok).toBe(true);
    expect(await R.submitReceipt(who(kid), input(kid.id, { amount: 99000 }), png(), "WEB", NOW)).toMatchObject({ ok: false, code: "tooMany" });
  });
});

describe("the queue and the files", () => {
  it("only the admin sees the queue (with the debt next to each receipt); students and parents see their own", async () => {
    expect(await R.receiptQueue(who(teacher), "PENDING", NOW)).toBeNull();
    expect(await R.receiptQueue(who(s1), "PENDING", NOW)).toBeNull();
    const q = (await R.receiptQueue(who(admin), "PENDING", NOW))!;
    expect(q.length).toBeGreaterThan(3); expect(q[0]!.debt.outstanding).toBeGreaterThanOrEqual(0);
    expect((await R.receiptsOfStudent(who(s1), s1.id))!.length).toBe(2);
    expect((await R.receiptsOfStudent(who(parent), s1.id))!.length).toBe(2);
    expect(await R.receiptsOfStudent(who(parent), s2.id)).toBeNull();
    expect(await R.receiptsOfStudent(who(s2), s1.id)).toBeNull();
    expect(await R.receiptsOfStudent(who(teacher), s1.id)).toBeNull();
  });
  it("a file opens for the admin, the student and a linked parent; for nobody else", async () => {
    const id = (await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id } })).id;
    for (const u of [admin, s1, parent]) expect(await R.receiptFile(who(u), id), u.role).not.toBeNull();
    for (const u of [s2, stranger, teacher]) expect(await R.receiptFile(who(u), id), u.role).toBeNull();
  });
});

describe("approving", () => {
  it("approve records ONE payment with a receipt number, links it, tells the student and the parent, writes an audit entry", async () => {
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id, amount: 400000 } });
    const r = await R.approveReceipt(who(admin), rec.id, {}, NOW);
    expect(r.ok).toBe(true); if (!r.ok) return;
    const after = await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } });
    expect(after).toMatchObject({ status: "APPROVED", reviewedById: admin.id });
    const pay = await db.payment.findUniqueOrThrow({ where: { id: after.paymentId! } });
    expect(pay).toMatchObject({ studentId: s1.id, amount: 400000, status: "ACTIVE", receiptNo: r.receiptNo, receivedById: admin.id });
    expect(pay.method).toBe("BANK_TRANSFER");
    expect(await db.notification.count({ where: { userId: s1.id, type: "RECEIPT_REVIEWED" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: parent.id, type: "RECEIPT_REVIEWED" } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "receipt.approve", entityId: rec.id, actorId: admin.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "payment.record", entityId: pay.id } })).toBe(1);
  });
  it("a second approval (and a rejection after an approval) is refused: still one payment", async () => {
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id, amount: 400000 } });
    expect(await R.approveReceipt(who(admin), rec.id, {}, NOW)).toMatchObject({ ok: false, code: "already" });
    expect(await R.rejectReceipt(who(admin), rec.id, "changed my mind", NOW)).toMatchObject({ ok: false, code: "already" });
    expect(await db.payment.count({ where: { studentId: s1.id } })).toBe(1);
    expect((await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } })).status).toBe("APPROVED"); // a decided receipt never changes
  });
  it("two admins approving at the same moment create exactly one payment", async () => {
    const admin2 = await mk("ADMIN", "Admin Two");
    const rec = (await R.submitReceipt(who(s2), input(s2.id, { amount: 222000 }), png(), "WEB", NOW)) as { ok: true; id: string };
    const rs = await Promise.all([R.approveReceipt(who(admin), rec.id, {}, NOW), R.approveReceipt(who(admin2), rec.id, {}, NOW), R.approveReceipt(who(admin), rec.id, {}, NOW)]);
    expect(rs.filter((x) => x.ok).length).toBe(1);
    expect(await db.payment.count({ where: { studentId: s2.id, amount: 222000 } })).toBe(1);
  });
  it("the admin can correct the amount and pick the method; a teacher / student / parent cannot approve or reject", async () => {
    const rec = (await R.submitReceipt(who(s2), input(s2.id, { amount: 301000 }), png(), "WEB", NOW)) as { ok: true; id: string };
    for (const u of [teacher, s2, parent]) {
      expect(await R.approveReceipt(who(u), rec.id, {}, NOW), u.role).toMatchObject({ ok: false, code: "forbidden" });
      expect(await R.rejectReceipt(who(u), rec.id, "nope nope", NOW), u.role).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect((await R.approveReceipt(who(admin), rec.id, { amount: 300000, method: "CARD" }, NOW)).ok).toBe(true);
    expect(await db.payment.findFirstOrThrow({ where: { studentId: s2.id, amount: 300000 } })).toMatchObject({ method: "CARD" });
    expect((await db.auditLog.findFirstOrThrow({ where: { action: "receipt.approve", entityId: rec.id } })).metadata).toContain("301000"); // what was asked is kept in the audit
  });
  it("voiding the payment is the only way to undo an approval; the receipt itself stays as it was", async () => {
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id, status: "APPROVED" } });
    const { voidPayment } = await import("./billing-db");
    expect((await voidPayment(admin.id, NOW, rec.paymentId!, "entered twice")).ok).toBe(true);
    const row = (await R.receiptsOfStudent(who(s1), s1.id))!.find((x) => x.id === rec.id)!;
    expect(row).toMatchObject({ status: "APPROVED", paymentVoided: true });
  });
});

describe("rejecting", () => {
  it("a reason is required and reaches the student and the parent; the status cannot change again", async () => {
    const rec = await db.paymentReceipt.findFirstOrThrow({ where: { studentId: s1.id, status: "PENDING" } });
    expect(await R.rejectReceipt(who(admin), rec.id, "  ", NOW)).toMatchObject({ ok: false, code: "invalid" });
    expect(await R.rejectReceipt(who(admin), rec.id, "ab", NOW)).toMatchObject({ ok: false, code: "invalid" });
    expect((await R.rejectReceipt(who(admin), rec.id, "Summa chekda koʻrinmayapti", NOW)).ok).toBe(true);
    expect(await db.paymentReceipt.findUniqueOrThrow({ where: { id: rec.id } })).toMatchObject({ status: "REJECTED", rejectReason: "Summa chekda koʻrinmayapti", paymentId: null, reviewedById: admin.id });
    expect(await db.payment.count({ where: { studentId: s1.id, amount: 410000 } })).toBe(0); // nothing was recorded
    const sn = await db.notification.findFirstOrThrow({ where: { userId: s1.id, type: "RECEIPT_REVIEWED", payload: { contains: "REJECTED" } } });
    expect(sn.payload).toContain("Summa chekda");
    expect(await db.notification.count({ where: { userId: parent.id, type: "RECEIPT_REVIEWED", payload: { contains: "REJECTED" } } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "receipt.reject", entityId: rec.id } })).toBe(1);
    expect(await R.approveReceipt(who(admin), rec.id, {}, NOW)).toMatchObject({ ok: false, code: "already" });
    expect((await R.receiptsOfStudent(who(s1), s1.id))!.find((x) => x.id === rec.id)).toMatchObject({ status: "REJECTED", rejectReason: "Summa chekda koʻrinmayapti" });
  });
});
