import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { announcementSchema, sanitizeBody, sortAnnouncements, stateOf, visibleToStudent } from "./announcement-core";

describe("announcement core", () => {
  const ok = { title: "Hello", body: "Body **md**", audience: "ALL_STUDENTS", groupIds: [], pinned: false, mode: "now", publishAt: null, expiresAt: null };
  it("validates and sanitizes (no raw HTML)", () => {
    const r = announcementSchema.safeParse({ ...ok, body: "Hi <script>alert(1)</script> <img src=x onerror=1> **bold**" });
    expect(r.success && r.data.body).toBe("Hi alert(1) **bold**");
    expect(sanitizeBody("a <b>b</b>")).toBe("a b");
    expect(announcementSchema.safeParse({ ...ok, title: "x" }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, body: "  " }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, audience: "GROUPS", groupIds: [] }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, audience: "NOBODY" }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, mode: "schedule", publishAt: null }).success).toBe(false);
    expect(announcementSchema.safeParse({ ...ok, mode: "schedule", publishAt: "2027-05-01T10:00", expiresAt: "2027-04-01T10:00" }).success).toBe(false);
    const sch = announcementSchema.safeParse({ ...ok, mode: "schedule", publishAt: "2027-05-01T10:00" });
    expect(sch.success && sch.data.publishAt?.toISOString()).toBe("2027-05-01T05:00:00.000Z"); // typed in Tashkent time
  });
  it("states and student visibility (scheduled, live, expired, archived)", () => {
    const now = new Date("2027-05-10T10:00:00Z");
    const a = (o: object) => ({ status: "PUBLISHED", publishAt: null, expiresAt: null, audience: "ALL_STUDENTS", groupIds: [] as string[], ...o });
    expect(stateOf(a({}), now)).toBe("live");
    expect(stateOf(a({ publishAt: new Date("2027-05-11T00:00:00Z") }), now)).toBe("scheduled");
    expect(stateOf(a({ expiresAt: new Date("2027-05-10T10:00:00Z") }), now)).toBe("expired");
    expect(stateOf(a({ status: "DRAFT" }), now)).toBe("draft");
    expect(stateOf(a({ status: "ARCHIVED" }), now)).toBe("archived");
    expect(visibleToStudent(a({}), [], now)).toBe(true);
    expect(visibleToStudent(a({ audience: "TEACHERS" }), [], now)).toBe(false);
    expect(visibleToStudent(a({ audience: "GROUPS", groupIds: ["g1"] }), ["g2"], now)).toBe(false);
    expect(visibleToStudent(a({ audience: "GROUPS", groupIds: ["g1"] }), ["g1", "g2"], now)).toBe(true);
    expect(visibleToStudent(a({ audience: "EVERYONE" }), [], now)).toBe(true);
    expect(visibleToStudent(a({ expiresAt: new Date("2027-05-09T00:00:00Z") }), [], now)).toBe(false);
  });
  it("pinned first, then newest", () => {
    const d = (n: number) => new Date(2027, 0, n);
    expect(sortAnnouncements([{ id: "a", pinned: false, publishAt: d(5), createdAt: d(1) }, { id: "b", pinned: true, publishAt: d(1), createdAt: d(1) }, { id: "c", pinned: false, publishAt: d(9), createdAt: d(1) }]).map((x) => x.id)).toEqual(["b", "c", "a"]);
  });
});

const file = path.join(os.tmpdir(), `ann-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db, A: typeof import("./announcement-db");
let n = 0;
const mk = (role: string, name: string, extra: Record<string, unknown> = {}) => db.user.create({ data: { role, fullName: name, phone: `+99890700${String(++n).padStart(4, "0")}`, passwordHash: "x", ...extra } });
const actor = (u: { id: string; role: string }) => ({ id: u.id, role: u.role as "STUDENT" | "TEACHER" | "ADMIN" });
let admin: any, t1: any, t2: any, g1: any, g2: any, s1: any, s2: any, s3: any, left: any, inactive: any;
const NOW = new Date("2027-05-10T10:00:00Z");
const input = (o: Record<string, unknown> = {}) => ({ title: "Title", body: "Body", audience: "GROUPS", groupIds: [] as string[], pinned: false, mode: "now", publishAt: null, expiresAt: null, ...o });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; A = await import("./announcement-db");
  admin = await mk("ADMIN", "Adm"); t1 = await mk("TEACHER", "T1"); t2 = await mk("TEACHER", "T2");
  g1 = await db.group.create({ data: { name: "G1", teacherId: t1.id, startDate: NOW } }); g2 = await db.group.create({ data: { name: "G2", teacherId: t2.id, startDate: NOW } });
  s1 = await mk("STUDENT", "S1"); s2 = await mk("STUDENT", "S2"); s3 = await mk("STUDENT", "S3"); left = await mk("STUDENT", "Left"); inactive = await mk("STUDENT", "Inactive", { status: "INACTIVE" });
  for (const [s, g, st] of [[s1, g1, "ACTIVE"], [s2, g1, "ACTIVE"], [s3, g2, "ACTIVE"], [left, g1, "LEFT"], [inactive, g1, "ACTIVE"]] as const) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id, status: st } });
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("announcements (database)", () => {
  it("audience resolution: group = ACTIVE enrollments of ACTIVE students; all students; teachers; everyone", async () => {
    expect((await A.audienceUserIds({ audience: "GROUPS", groupIds: [g1.id] })).sort()).toEqual([s1.id, s2.id].sort());
    expect((await A.audienceUserIds({ audience: "ALL_STUDENTS", groupIds: [] })).sort()).toEqual([s1.id, s2.id, s3.id, left.id].sort());
    expect((await A.audienceUserIds({ audience: "TEACHERS", groupIds: [] })).sort()).toEqual([t1.id, t2.id].sort());
    expect(await A.audienceUserIds({ audience: "EVERYONE", groupIds: [] })).toHaveLength(7); // admin + 2 teachers + 4 active students (the INACTIVE one is excluded)
  });
  it("a teacher can post only to their OWN groups; admin to any audience", async () => {
    expect(await A.saveAnnouncement(actor(t1), input({ groupIds: [g2.id] }), null, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await A.saveAnnouncement(actor(t1), input({ audience: "ALL_STUDENTS" }), null, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await A.saveAnnouncement(actor(t1), input({ audience: "EVERYONE" }), null, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await A.saveAnnouncement(actor(s1), input({ groupIds: [g1.id] }), null, NOW)).toMatchObject({ ok: false, code: "forbidden" });
    const r = await A.saveAnnouncement(actor(t1), input({ groupIds: [g1.id], title: "Homework" }), null, NOW);
    expect(r.ok).toBe(true);
    expect((await A.saveAnnouncement(actor(admin), input({ audience: "EVERYONE", title: "Everyone" }), null, NOW)).ok).toBe(true);
  });
  it("publishing notifies exactly the audience, once", async () => {
    const hw = await db.announcement.findFirstOrThrow({ where: { title: "Homework" } });
    const got = async (uid: string) => db.notification.count({ where: { userId: uid, type: "ANNOUNCEMENT", payload: { contains: hw.id } } });
    expect([await got(s1.id), await got(s2.id), await got(s3.id), await got(left.id), await got(t1.id)]).toEqual([1, 1, 0, 0, 0]);
    expect(await A.publishDue(NOW)).toBe(0); // idempotent
    expect(await got(s1.id)).toBe(1);
  });
  it("students see only announcements addressed to them, pinned first; other group does not", async () => {
    await A.saveAnnouncement(actor(t1), input({ groupIds: [g1.id], title: "Pinned one", pinned: true }), null, NOW);
    const mine = (await A.studentAnnouncements(actor(s1), NOW)).map((a) => a.title);
    expect(mine[0]).toBe("Pinned one"); expect(mine).toContain("Homework"); expect(mine).toContain("Everyone");
    const other = (await A.studentAnnouncements(actor(s3), NOW)).map((a) => a.title);
    expect(other).toContain("Everyone"); expect(other).not.toContain("Homework");
    expect(await A.studentAnnouncements(actor(t1), NOW)).toEqual([]);
  });
  it("scheduled: invisible and silent until due, then notified lazily (and by the cron path); expired ones disappear", async () => {
    const later = new Date(NOW.getTime() + 3600_000);
    const r = await A.saveAnnouncement(actor(t1), input({ groupIds: [g1.id], title: "Later", mode: "schedule", publishAt: "2027-05-10T16:00" }), null, NOW); // 11:00 UTC
    if (!r.ok) throw new Error("save");
    const count = () => db.notification.count({ where: { type: "ANNOUNCEMENT", payload: { contains: r.id } } });
    expect(await count()).toBe(0);
    expect((await A.studentAnnouncements(actor(s1), NOW)).map((a) => a.title)).not.toContain("Later");
    expect((await A.studentAnnouncements(actor(s1), later)).map((a) => a.title)).toContain("Later"); // lazily published
    expect(await count()).toBe(2);
    // expiry
    const e = await A.saveAnnouncement(actor(admin), input({ audience: "ALL_STUDENTS", title: "Short", expiresAt: "2027-05-10T16:00" }), null, NOW);
    expect(e.ok).toBe(true);
    expect((await A.studentAnnouncements(actor(s1), NOW)).map((a) => a.title)).toContain("Short");
    expect((await A.studentAnnouncements(actor(s1), new Date("2027-05-10T12:00:00Z"))).map((a) => a.title)).not.toContain("Short");
  });
  it("read by X of Y comes from notification read state; only the author edits", async () => {
    const hw = await db.announcement.findFirstOrThrow({ where: { title: "Homework" } });
    await db.notification.updateMany({ where: { userId: s1.id, type: "ANNOUNCEMENT", payload: { contains: hw.id } }, data: { readAt: NOW } });
    const rows = await A.staffAnnouncements(actor(t1), NOW);
    expect(rows.find((x) => x.id === hw.id)).toMatchObject({ read: 1, total: 2, state: "live" });
    expect(rows.every((x) => x.mine)).toBe(true); // a teacher lists only their own
    expect((await A.staffAnnouncements(actor(admin), NOW)).length).toBeGreaterThan(rows.length);
    expect(await A.deleteAnnouncement(actor(t2), hw.id)).toMatchObject({ ok: false });
    expect(await A.announcementForEditor(actor(t2), hw.id)).toBeNull();
    expect(await A.deleteAnnouncement(actor(t1), hw.id)).toEqual({ ok: true });
  });
  it("notifying 300 students is fast (batched)", async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({ role: "STUDENT", fullName: `Bulk${i}`, phone: `+99890800${String(i).padStart(4, "0")}`, passwordHash: "x" }));
    await db.user.createMany({ data: many });
    const t = Date.now();
    await A.saveAnnouncement(actor(admin), input({ audience: "ALL_STUDENTS", title: "Bulk" }), null, NOW);
    expect(Date.now() - t).toBeLessThan(5000);
    expect(await db.notification.count({ where: { type: "ANNOUNCEMENT", payload: { contains: (await db.announcement.findFirstOrThrow({ where: { title: "Bulk" } })).id } } })).toBeGreaterThanOrEqual(300);
  });
});
