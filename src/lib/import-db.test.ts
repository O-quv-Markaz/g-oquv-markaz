import { execSync } from "node:child_process";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestSchema } from "../test/test-db";

/** The student import against a real (throw-away) PostgreSQL schema built from the migrations. */
const testDb = createTestSchema("import");
process.env.DATABASE_URL = testDb.url;

type Db = typeof import("./db")["db"];
let db: Db;
let I: typeof import("./import-db");
let admin: { id: string; role: string }, teacher: { id: string; role: string };
let gA = "", gFull = "";
let n = 0;

const HEAD = ["Oʻquvchi ismi*", "Oʻquvchi familiyasi*", "Telefon raqami*", "Tugʻilgan sanasi", "Jinsi", "Guruh nomi", "Ota-ona ismi", "Ota-ona telefoni", "Qarindoshlik", "Oylik toʻlov summasi", "Izoh"];
async function xlsx(rows: unknown[][], head: string[] = HEAD) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("S");
  ws.addRow(head); rows.forEach((r) => ws.addRow(r));
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const csv = (text: string) => new TextEncoder().encode(text);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db;
  I = await import("./import-db");
  const mk = async (role: string, name: string) => ({ id: (await db.user.create({ data: { role, fullName: name, phone: `+99890500${String(++n).padStart(4, "0")}`, passwordHash: "x" } })).id, role });
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher");
  gA = (await db.group.create({ data: { name: "Beginners A1", teacherId: teacher.id, startDate: new Date(), capacity: 10, monthlyFee: 400000 } })).id;
  gFull = (await db.group.create({ data: { name: "Tiny", teacherId: teacher.id, startDate: new Date(), capacity: 1, monthlyFee: 300000 } })).id;
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); });

describe("permissions and file checks", () => {
  it("only an admin may preview or import", async () => {
    const f = await xlsx([["A", "B", "90 600 00 01"]]);
    expect(await I.previewImport(teacher, "a.xlsx", f)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await I.runImport(teacher, "a.xlsx", f)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await I.previewImport({ id: "s", role: "STUDENT" }, "a.xlsx", f)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await I.previewImport({ id: "p", role: "PARENT" }, "a.xlsx", f)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await I.listBatches(teacher)).toBeNull();
    expect(await db.user.count({ where: { phone: "+998906000001" } })).toBe(0);
  });
  it("the content is checked, not only the name", async () => {
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0]);
    expect(await I.previewImport(admin, "students.xlsx", exe)).toMatchObject({ ok: false, code: "badType" });
    expect(await I.previewImport(admin, "students.csv", exe)).toMatchObject({ ok: false, code: "badType" });
    expect(await I.previewImport(admin, "students.xlsx", csv("a,b\n1,2"))).toMatchObject({ ok: false, code: "badType" }); // csv text under an xlsx name
    expect(await I.previewImport(admin, "students.txt", csv("a,b\n1,2"))).toMatchObject({ ok: false, code: "badType" });
    expect(await I.previewImport(admin, "x.xlsx", new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3, 4]))).toMatchObject({ ok: false, code: "badFile" }); // zip signature, not a workbook
    expect(await I.previewImport(admin, "x.csv", new Uint8Array())).toMatchObject({ ok: false, code: "empty" });
    expect(await I.previewImport(admin, "x.csv", csv("Guruh nomi\nA"))).toMatchObject({ ok: false, code: "missingColumns" });
    expect(await I.previewImport(admin, "x.csv", new Uint8Array(2 * 1024 * 1024 + 1).fill(65))).toMatchObject({ ok: false, code: "tooBig" });
  });
  it("formula cells are read as their stored value, never executed", async () => {
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("S");
    ws.addRow(HEAD); ws.addRow(["Ali", "Valiyev", { formula: "1+1", result: 5 }, "", "", "", "", "", "", "", ""]);
    ws.addRow(["=cmd|' /C calc'!A0", "Hack", "90 600 00 02", "", "", "", "", "", "", "", ""]);
    const p = await I.previewImport(admin, "f.xlsx", new Uint8Array(await wb.xlsx.writeBuffer()));
    expect(p.ok && p.preview.rows[0]!.errors).toEqual(["phoneInvalid"]); // the result 5 is used, not recomputed, and is not a phone
    expect(p.ok && p.preview.rows[1]!.name).toBe("=cmd|' /C calc'!A0 Hack"); // plain text stays plain text
  });
});

describe("preview", () => {
  it("shows ready / error / duplicate per row and changes nothing", async () => {
    await db.user.create({ data: { role: "STUDENT", fullName: "Existing Kid", phone: "+998906000010", passwordHash: "x" } });
    const f = await xlsx([
      ["Aziza", "Karimova", "+998 90 600 00 03", "14.05.2012", "Qiz", "Beginners A1", "Dilfuza Karimova", "+998 91 600 00 04", "Ona", 450000, "izoh"],
      ["", "NoName", "90 600 00 05"],
      ["Dup", "InFile", "906000003"],
      ["Old", "Exists", "90 600 00 10"],
    ]);
    const before = await db.user.count();
    const p = await I.previewImport(admin, "list.xlsx", f);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.preview.summary).toMatchObject({ total: 4, ready: 1, errors: 1, duplicates: 2 });
    expect(p.preview.rows.map((r) => r.status)).toEqual(["READY", "ERROR", "DUPLICATE", "DUPLICATE"]);
    expect(p.preview.rows[0]).toMatchObject({ group: "Beginners A1", fee: 450000, parent: "+998916000004" });
    expect(await db.user.count()).toBe(before);
    expect(await db.importBatch.count()).toBe(0);
  });
  it("unknown columns and the order of columns do not matter", async () => {
    const f = await xlsx([["90 600 00 20", "Vali", "Aliyev", "ignored"]], ["Telefon", "Ismi", "Familiyasi", "Mystery"]);
    const p = await I.previewImport(admin, "o.xlsx", f);
    expect(p.ok && p.preview.unknownColumns).toEqual(["Mystery"]);
    expect(p.ok && p.preview.summary.ready).toBe(1);
  });
  it("csv works (semicolon, BOM)", async () => {
    const p = await I.previewImport(admin, "x.csv", csv("\uFEFFIsmi;Familiyasi;Telefon\nAnvar;Toshev;90 600 00 21\n"));
    expect(p.ok && p.preview.summary.ready).toBe(1);
  });
});

describe("import", () => {
  it("creates accounts with temporary passwords, groups, own price, parents; skips bad rows; keeps history and audit", async () => {
    const f = await xlsx([
      ["Aziza", "Karimova", "+998 90 600 00 03", "14.05.2012", "Qiz", "Beginners A1", "Dilfuza Karimova", "+998 91 600 00 04", "Ona", 450000, "birinchi"],
      ["Bobur", "Karimov", "90 600 00 30", "", "", "Beginners A1", "Dilfuza Karimova", "91 600 00 04", "Ona", 400000, ""], // the same parent again, price = group price
      ["", "NoName", "90 600 00 05"],
      ["Old", "Exists", "90 600 00 10"],
      ["Nodob", "Kid", "90 600 00 31", "", "", "Tiny"],
      ["Second", "Kid", "90 600 00 32", "", "", "Tiny"], // over capacity (1)
    ]);
    const r = await I.runImport(admin, "real.xlsx", f);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r).toMatchObject({ created: 4, skipped: 2, parentsCreated: 1, parentsLinked: 1 });
    expect(r.overCapacity).toEqual([{ groupId: gFull, name: "Tiny", capacity: 1, active: 0, adding: 2 }]);

    const aziza = await db.user.findUnique({ where: { phone: "+998906000003" }, include: { enrollments: true } });
    expect(aziza).toMatchObject({ role: "STUDENT", mustChangePassword: true, gender: "FEMALE", fullName: "Aziza Karimova" });
    expect(aziza!.dateOfBirth?.toISOString().slice(0, 10)).toBe("2012-05-14");
    expect(aziza!.enrollments[0]).toMatchObject({ groupId: gA, monthlyFeeOverride: 450000, note: "birinchi" }); // differs from the group price: own price
    const bobur = await db.user.findUnique({ where: { phone: "+998906000030" }, include: { enrollments: true } });
    expect(bobur!.enrollments[0]!.monthlyFeeOverride).toBeNull(); // same as the group price: no override

    // passwords: returned once, hashed in the database, never equal to each other
    const pw = r.students.map((s) => s.password);
    expect(new Set(pw).size).toBe(pw.length);
    expect(pw.every((p) => p.length >= 10)).toBe(true);
    const bcrypt = (await import("bcryptjs")).default;
    expect(await bcrypt.compare(r.students[0]!.password, aziza!.passwordHash)).toBe(true);
    expect(JSON.stringify(await db.importRow.findMany())).not.toContain(r.students[0]!.password);
    expect(JSON.stringify(await db.auditLog.findMany())).not.toContain(r.students[0]!.password);

    // parent: one account for both children, created once, links ACTIVE, guardian phone set
    expect(await db.user.count({ where: { phone: "+998916000004", role: "PARENT" } })).toBe(1);
    const links = await db.parentStudent.findMany({ where: { parent: { phone: "+998916000004" } } });
    expect(links.map((l) => [l.relation, l.status])).toEqual([["MOTHER", "ACTIVE"], ["MOTHER", "ACTIVE"]]);
    expect(aziza!.guardianPhone).toBe("+998916000004");
    expect(r.students[0]!.parentPassword.length).toBeGreaterThan(8); expect(r.students[1]!.parentPassword).toBe("");

    // skipped rows were not created
    expect(await db.user.count({ where: { phone: "+998906000005" } })).toBe(0);
    // history + audit
    const b = await db.importBatch.findUnique({ where: { id: r.batchId }, include: { rows: true } });
    expect(b).toMatchObject({ createdById: admin.id, totalRows: 6, created: 4, skipped: 2, errorRows: 1, duplicateRows: 1, parentsCreated: 1, parentsLinked: 1, overCapacityGroups: 1, fileName: "real.xlsx" });
    expect(b!.rows.map((x) => x.status)).toEqual(["CREATED", "CREATED", "ERROR", "DUPLICATE", "CREATED", "CREATED"]);
    expect(b!.rows[5]!.warnings).toContain("overCapacity");
    expect(await db.auditLog.count({ where: { action: "import.students", entityId: r.batchId, actorId: admin.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { action: "student.create" } })).toBeGreaterThanOrEqual(4);
    expect((await I.listBatches(admin))![0]!.created).toBe(4);
    expect((await I.getBatch(admin, r.batchId))!.rows.length).toBe(6);
    expect(await I.getBatch(teacher, r.batchId)).toBeNull();
  });
  it("uploading the same file again creates nobody twice (all duplicates)", async () => {
    const f = await xlsx([["Aziza", "Karimova", "+998 90 600 00 03"], ["Bobur", "Karimov", "90 600 00 30"]]);
    const r = await I.runImport(admin, "again.xlsx", f);
    expect(r).toMatchObject({ ok: true, created: 0, skipped: 2 });
    expect(await db.user.count({ where: { phone: "+998906000003" } })).toBe(1);
  });
  it("a parent phone that belongs to a non-parent only warns: the student is imported, the parent is not linked; the next child still attaches to the parent", async () => {
    const f = await xlsx([
      ["Zoir", "One", "90 600 00 40", "", "", "", "Someone", "90 600 00 10", "Ota"], // parent phone = an existing STUDENT
      ["Zoya", "Two", "90 600 00 41", "", "", "", "Dilfuza Karimova", "91 600 00 04", "Ona"], // existing parent account gets a third child
    ]);
    const r = await I.runImport(admin, "p.xlsx", f);
    expect(r).toMatchObject({ ok: true, created: 2, skipped: 0, parentsCreated: 0, parentsLinked: 1 });
    const zoir = await db.user.findUniqueOrThrow({ where: { phone: "+998906000040" } });
    expect(zoir.role).toBe("STUDENT"); expect(zoir.guardianPhone).toBeNull();
    expect(await db.parentStudent.count({ where: { studentId: zoir.id } })).toBe(0); // not linked to anybody
    expect(await db.parentStudent.count({ where: { parent: { phone: "+998916000004" }, status: "ACTIVE" } })).toBe(3);
    expect(await db.importRow.findFirst({ where: { batchId: r.ok ? r.batchId : "", rowNo: 2 } })).toMatchObject({ status: "CREATED", warnings: "parentPhoneNotParent" });
  });
  it("a note is saved on the student's profile even without a group", async () => {
    const f = await xlsx([["Noa", "Note", "90 600 00 60", "", "", "", "", "", "", "", "calls after 18:00"]]);
    const r = await I.runImport(admin, "n.xlsx", f);
    expect(r).toMatchObject({ ok: true, created: 1 });
    expect(await db.user.findUniqueOrThrow({ where: { phone: "+998906000060" } })).toMatchObject({ adminNote: "calls after 18:00" });
    expect(await db.enrollment.count({ where: { student: { phone: "+998906000060" } } })).toBe(0);
  });
  it("a row that fails at write time (phone taken a moment ago) is skipped and the rest still import", async () => {
    const f = await xlsx([["Race", "One", "90 600 00 50"], ["Race", "Two", "90 600 00 51"]]);
    const p = await I.previewImport(admin, "r.xlsx", f);
    expect(p.ok && p.preview.summary.ready).toBe(2);
    await db.user.create({ data: { role: "STUDENT", fullName: "Sneaky", phone: "+998906000050", passwordHash: "x" } }); // appears after the preview
    const r = await I.runImport(admin, "r.xlsx", f);
    expect(r).toMatchObject({ ok: true, created: 1, skipped: 1 });
    expect(await db.user.findUnique({ where: { phone: "+998906000051" } })).not.toBeNull();
  });
});
