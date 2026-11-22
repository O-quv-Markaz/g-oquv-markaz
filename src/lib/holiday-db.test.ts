import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessonKey } from "./attendance-core";
import { holidayLessonKeys, holidayNameOf, holidayOn, holidaySchema, holidayReason } from "./holiday-core";

describe("holiday core", () => {
  it("validates names and dates (end not before start, real dates, max 120 days)", () => {
    expect(holidaySchema.safeParse({ name: " <b>Navro'z</b> ", startDate: "2027-03-21", endDate: "2027-03-21" })).toMatchObject({ success: true, data: { name: "Navro'z" } });
    expect(holidaySchema.safeParse({ name: "X", startDate: "2027-03-21", endDate: "2027-03-21" }).success).toBe(false);
    expect(holidaySchema.safeParse({ name: "Break", startDate: "2027-03-22", endDate: "2027-03-21" }).success).toBe(false);
    expect(holidaySchema.safeParse({ name: "Break", startDate: "2027-02-30", endDate: "2027-03-01" }).success).toBe(false);
    expect(holidaySchema.safeParse({ name: "Break", startDate: "2027-01-01", endDate: "2027-12-31" }).success).toBe(false);
  });
  it("holidayOn is inclusive on both ends", () => {
    const h = [{ name: "A", startDate: "2027-03-20", endDate: "2027-03-22" }];
    expect(holidayOn(h, "2027-03-19")).toBeNull(); expect(holidayOn(h, "2027-03-20")?.name).toBe("A"); expect(holidayOn(h, "2027-03-22")?.name).toBe("A"); expect(holidayOn(h, "2027-03-23")).toBeNull();
  });
  it("lesson keys: only the group's weekdays inside the range, reason carries the name", () => {
    // 2027-03-22 is a Monday (1), 2027-03-24 a Wednesday (3)
    const keys = holidayLessonKeys([{ name: "Break", startDate: "2027-03-22", endDate: "2027-03-24" }], [{ id: "g", schedule: [{ id: "s1", weekday: 1 }, { id: "s2", weekday: 3 }, { id: "s3", weekday: 5 }] }], "2027-03-23", "2027-03-31", (g, s, d) => `${g}:${s}:${d}`);
    expect([...keys.keys()]).toEqual(["g:s2:2027-03-24"]);
    expect(holidayNameOf(keys.get("g:s2:2027-03-24"))).toBe("Break");
    expect(holidayNameOf("some other reason")).toBeNull(); expect(holidayReason("X")).toBe("HOLIDAY:X");
  });
});

const file = path.join(os.tmpdir(), `holiday-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db, H: typeof import("./holiday-db"), A: typeof import("./attendance-db");
let adminId = "", groupId = "", scheduleId = "", s1 = "", s2 = "", s3 = "";
const WED = "2027-03-17", THU = "2027-03-18", NOW = new Date("2027-03-25T12:00:00Z"), TODAY = "2027-03-25";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; H = await import("./holiday-db"); A = await import("./attendance-db");
  const mk = (role: string, n: number) => db.user.create({ data: { role, fullName: `U${n}`, phone: `+99890600${String(n).padStart(4, "0")}`, passwordHash: "x" } });
  adminId = (await mk("ADMIN", 1)).id; s1 = (await mk("STUDENT", 2)).id; s2 = (await mk("STUDENT", 3)).id; s3 = (await mk("STUDENT", 4)).id;
  const g = await db.group.create({ data: { name: "G", startDate: new Date("2027-01-01T00:00:00Z"), status: "ACTIVE", schedule: { create: [{ weekday: 3, startTime: "10:00", endTime: "11:00" }] } }, include: { schedule: true } });
  groupId = g.id; scheduleId = g.schedule[0]!.id;
  for (const s of [s1, s2, s3]) await db.enrollment.create({ data: { studentId: s, groupId, joinedAt: new Date("2027-01-01T00:00:00Z") } });
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("holiday integration", () => {
  it("without a holiday, finalization creates SYSTEM absences; QR and MANUAL records stay", async () => {
    await db.attendance.create({ data: { studentId: s2, groupId, scheduleId, lessonDate: WED, startTime: "10:00", endTime: "11:00", status: "PRESENT", source: "QR", checkInAt: new Date("2027-03-17T05:05:00Z"), checkOutAt: new Date("2027-03-17T06:00:00Z") } });
    await db.attendance.create({ data: { studentId: s3, groupId, scheduleId, lessonDate: WED, startTime: "10:00", endTime: "11:00", status: "ABSENT", source: "MANUAL", note: "teacher marked" } });
    const r = await A.finalizeRange([groupId], WED, WED, NOW, false);
    expect(r.absences).toBe(1); // only s1 had no record
    expect(await db.attendance.count({ where: { groupId, lessonDate: WED, source: "SYSTEM", status: "ABSENT" } })).toBe(1);
  });
  it("adding a holiday over past dates asks for confirmation with the number of affected records", async () => {
    const pre = await H.previewHoliday({ name: "Spring break", startDate: WED, endDate: THU });
    expect(pre).toEqual({ ok: true, affected: 1 });
    const refused = await H.saveHoliday(adminId, { name: "Spring break", startDate: WED, endDate: THU }, null, false, TODAY);
    expect(refused).toMatchObject({ ok: false, affected: 1, errors: { form: "needsConfirm" } });
    expect(await db.holiday.count()).toBe(0);
  });
  it("confirming removes ONLY the SYSTEM absences, keeps QR and MANUAL, and writes an audit entry", async () => {
    const r = await H.saveHoliday(adminId, { name: "Spring break", startDate: WED, endDate: THU }, null, true, TODAY);
    expect(r).toMatchObject({ ok: true, removed: 1 });
    const rows = await db.attendance.findMany({ where: { groupId, lessonDate: WED } });
    expect(rows.map((x) => x.source).sort()).toEqual(["MANUAL", "QR"]);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "holiday.create" } });
    expect(JSON.parse(log.metadata)).toMatchObject({ name: "Spring break", removedSystemAbsences: 1 });
  });
  it("lessons on a holiday are like cancelled lessons: no absences are created, with the holiday name as the reason", async () => {
    const c = await A.loadCancelled([groupId], WED, WED);
    expect(holidayNameOf(c.get(lessonKey(groupId, scheduleId, WED)))).toBe("Spring break");
    const r = await A.finalizeRange([groupId], WED, THU, NOW, false);
    expect(r.absences).toBe(0);
    expect(await db.attendance.count({ where: { groupId, lessonDate: WED, source: "SYSTEM" } })).toBe(0);
    // a Wednesday outside the holiday is still finalized
    expect((await A.finalizeRange([groupId], "2027-03-24", "2027-03-24", NOW, false)).absences).toBe(3);
  });
  it("deleting a holiday recreates nothing; finalization applies to dates not finalized yet (and a past date can be finalized again)", async () => {
    const h = await db.holiday.findFirstOrThrow();
    expect(await H.deleteHoliday(adminId, h.id)).toEqual({ ok: true });
    expect(await db.attendance.count({ where: { groupId, lessonDate: WED, source: "SYSTEM" } })).toBe(0); // nothing recreated by the delete itself
    expect(await db.auditLog.count({ where: { action: "holiday.delete" } })).toBe(1);
  });
  it("a holiday on future dates needs no confirmation", async () => {
    const r = await H.saveHoliday(adminId, { name: "Future", startDate: "2027-04-07", endDate: "2027-04-08" }, null, false, TODAY);
    expect(r).toMatchObject({ ok: true, removed: 0 });
    expect((await H.loadHolidays("2027-04-01", "2027-04-30")).map((x) => x.name)).toEqual(["Future"]);
  });
});
