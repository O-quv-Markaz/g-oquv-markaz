import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const file = path.join(os.tmpdir(), `xp-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db;
let X: typeof import("./xp");
let uid = "";
const at = (iso: string) => new Date(`${iso}+05:00`);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db;
  X = await import("./xp");
  uid = (await db.user.create({ data: { role: "STUDENT", fullName: "Xp Student", phone: "+998900001111", passwordHash: "x" } })).id;
});
afterAll(async () => { await db.$disconnect(); for (const s of ["", "-journal"]) fs.rmSync(file + s, { force: true }); });

describe("awardXp", () => {
  it("is idempotent per lesson and updates cached stats", async () => {
    const a = await X.awardLesson(uid, "L1", at("2026-11-18T10:00:00"));
    const b = await X.awardLesson(uid, "L1", at("2026-11-19T10:00:00"));
    expect(a.awarded).toBe(20);
    expect(b).toMatchObject({ awarded: 0, duplicate: true });
    expect((await db.userStats.findUnique({ where: { userId: uid } }))!.totalXp).toBe(20);
  });
  it("concurrent identical awards give XP once", async () => {
    const rs = await Promise.all([1, 2, 3].map(() => X.awardAttendance(uid, "g", "s", "2026-11-18", at("2026-11-18T11:00:00"))));
    expect(rs.reduce((n, r) => n + r.awarded, 0)).toBe(5);
  });
  it("daily goal once per Tashkent day, again the next day", async () => {
    expect((await X.awardDailyGoal(uid, at("2026-11-18T23:50:00"))).awarded).toBe(10);
    expect((await X.awardDailyGoal(uid, at("2026-11-18T23:59:00"))).awarded).toBe(0);
    expect((await X.awardDailyGoal(uid, at("2026-11-19T00:01:00"))).awarded).toBe(10);
  });
  it("flashcard daily cap is enforced, never negative, resets next day", async () => {
    const day = "2026-11-20";
    let got = 0;
    for (let i = 0; i < 6; i++) got += (await X.awardXp(uid, "FLASHCARD", 10, "Session", `s${i}`, at(`${day}T10:0${i}:00`))).awarded;
    expect(got).toBe(40);
    expect((await X.awardXp(uid, "FLASHCARD", -5, "Session", "neg", at(`${day}T12:00:00`))).awarded).toBe(0);
    expect((await X.awardXp(uid, "FLASHCARD", 10, "Session", "next", at("2026-11-21T10:00:00"))).awarded).toBe(10);
  });
  it("level-up creates exactly one notification", async () => {
    const u2 = (await db.user.create({ data: { role: "STUDENT", fullName: "Lv Student", phone: "+998900002222", passwordHash: "x" } })).id;
    await X.awardLesson(u2, "a", at("2026-11-18T10:00:00"));
    const r = await X.awardLesson(u2, "b", at("2026-11-18T10:05:00")); // 40 xp
    expect(r.leveledUp).toBe(false);
    const r3 = await X.awardLesson(u2, "c", at("2026-11-18T10:10:00")); // 60 xp -> level 2
    expect(r3).toMatchObject({ leveledUp: true, level: 2 });
    expect(await db.notification.count({ where: { userId: u2, type: "LEVEL_UP" } })).toBe(1);
  });
});

describe("voidXp (rejected scan)", () => {
  it("revokes once, recomputes stats, ignores voided events in daily caps, never re-awards", async () => {
    const u = (await db.user.create({ data: { role: "STUDENT", fullName: "Void Student", phone: "+998900003333", passwordHash: "x" } })).id;
    await X.awardLesson(u, "vl", at("2026-11-18T10:00:00"));
    await X.awardAttendance(u, "g", "s", "2026-11-18", at("2026-11-18T11:00:00"));
    expect((await db.userStats.findUnique({ where: { userId: u } }))!.totalXp).toBe(25);
    const r = await X.voidAttendance(u, "g", "s", "2026-11-18", at("2026-11-18T12:00:00"));
    expect(r).toMatchObject({ voided: true, totalXp: 20 });
    expect(await X.voidAttendance(u, "g", "s", "2026-11-18", at("2026-11-18T12:05:00"))).toMatchObject({ voided: false, totalXp: 20 });
    expect((await X.awardAttendance(u, "g", "s", "2026-11-18", at("2026-11-18T13:00:00"))).awarded).toBe(0);
    expect((await db.user.findUnique({ where: { id: u } }))!.points).toBe(20);
  });
});
