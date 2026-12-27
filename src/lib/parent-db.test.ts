import { execSync } from "node:child_process";
import fs from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestSchema } from "../test/test-db";

/** The parent role against a real (throw-away) PostgreSQL schema built from the migrations. */
const testDb = createTestSchema("parents");
process.env.DATABASE_URL = testDb.url;

type Db = typeof import("./db")["db"];
let db: Db;
let P: typeof import("./parent-db");
let PN: typeof import("./parent-notify");
let PJ: typeof import("./parent-jobs");
let HW: typeof import("./homework-db");
let perms: typeof import("./permissions");
type Who = { id: string; role: string };
let admin: Who, teacher: Who, teacher2: Who, kid1: Who, kid2: Who, stranger: Who;
let g1 = "", n = 0;
const at = (iso: string) => new Date(`${iso}+05:00`);
const NOW = at("2026-12-28T10:00:00"); // a Monday

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db;
  P = await import("./parent-db"); PN = await import("./parent-notify"); PJ = await import("./parent-jobs"); HW = await import("./homework-db"); perms = await import("./permissions");
  const mk = async (role: string, name: string, extra: Record<string, unknown> = {}) => ({ id: (await db.user.create({ data: { role, fullName: name, phone: `+99890400${String(++n).padStart(4, "0")}`, passwordHash: "x", ...extra } })).id, role });
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher One"); teacher2 = await mk("TEACHER", "Teacher Two");
  kid1 = await mk("STUDENT", "Kid One"); kid2 = await mk("STUDENT", "Kid Two"); stranger = await mk("STUDENT", "Stranger");
  g1 = (await db.group.create({ data: { name: "Group A", teacherId: teacher.id, startDate: NOW } })).id;
  for (const k of [kid1, kid2]) await db.enrollment.create({ data: { studentId: k.id, groupId: g1, joinedAt: NOW } });
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); });

const add = (studentId: string, phone: string, name = "Parent X", relation = "FATHER") => P.addParent(admin, studentId, { fullName: name, phone, relation });
const parentUser = async (id: string): Promise<Who> => ({ id, role: "PARENT" });
const PH1 = "+998901112233", PH2 = "+998901112244";

describe("connecting parents", () => {
  it("only an admin connects; the phone becomes a PARENT account with a temporary password that must be changed", async () => {
    expect(await P.addParent(teacher, kid1.id, { fullName: "Nope", phone: PH1, relation: "FATHER" })).toEqual({ ok: false, code: "forbidden" });
    expect(await P.addParent(kid1, kid1.id, { fullName: "Nope", phone: PH1, relation: "FATHER" })).toEqual({ ok: false, code: "forbidden" });
    const r = await add(kid1.id, PH1, "Father One");
    expect(r.ok && r.created && !!r.tempPassword).toBe(true);
    const u = await db.user.findUnique({ where: { phone: PH1 } });
    expect(u?.role).toBe("PARENT"); expect(u?.mustChangePassword).toBe(true);
    expect(u?.passwordHash).not.toBe(r.ok ? r.tempPassword : "");
  });
  it("a second child goes to the SAME account (no new account) and the guardian phone is set only when empty", async () => {
    const r = await add(kid2.id, PH1, "Other Name");
    expect(r.ok && !r.created && !r.tempPassword).toBe(true);
    expect(await db.user.count({ where: { phone: PH1 } })).toBe(1);
    expect(await db.user.count({ where: { role: "PARENT" } })).toBe(1);
    expect(await db.parentStudent.count({ where: { parent: { phone: PH1 }, status: "ACTIVE" } })).toBe(2);
    expect((await db.user.findUnique({ where: { id: kid1.id } }))?.guardianPhone).toBe(PH1);
    await db.user.update({ where: { id: stranger.id }, data: { guardianPhone: "+998909999999" } });
    await add(stranger.id, PH2);
    expect((await db.user.findUnique({ where: { id: stranger.id } }))?.guardianPhone).toBe("+998909999999"); // never overwritten
  });
  it("a student can have two parents; the same pair twice and non-parent phones are refused", async () => {
    expect((await add(kid1.id, "+998901112255", "Mother One", "MOTHER")).ok).toBe(true);
    expect(await add(kid1.id, PH1)).toEqual({ ok: false, code: "already" });
    const t = await db.user.findFirst({ where: { role: "TEACHER" } });
    expect(await add(kid1.id, t!.phone)).toEqual({ ok: false, code: "notParent" });
    expect(await add(kid1.id, "12")).toEqual({ ok: false, code: "invalid" });
    expect(await add("missing", PH1)).toEqual({ ok: false, code: "notFound" });
  });
  it("is audited", async () => {
    expect(await db.auditLog.count({ where: { action: "parent.link", actorId: admin.id } })).toBeGreaterThanOrEqual(3);
    expect(await db.auditLog.count({ where: { action: "parent.create" } })).toBeGreaterThanOrEqual(1);
  });
});

describe("what a parent can see", () => {
  it("only linked children; a foreign child is null (the page answers 404)", async () => {
    const parent = await parentUser((await db.user.findUnique({ where: { phone: PH1 } }))!.id);
    expect((await P.childFor(parent, kid1.id))?.id).toBe(kid1.id);
    expect((await P.childFor(parent, kid2.id))?.id).toBe(kid2.id);
    expect(await P.childFor(parent, stranger.id)).toBeNull();
    expect(await P.childFor(parent, "nope")).toBeNull();
    expect((await P.childrenOf(parent)).map((c) => c.id).sort()).toEqual([kid1.id, kid2.id].sort());
    expect(await P.childFor({ id: kid1.id, role: "STUDENT" }, kid1.id)).toBeNull(); // not a parent
    expect(await P.childFor(admin, kid1.id)).toBeNull();
  });
  it("the other parent of the same child does not see the first parent's other children", async () => {
    const mother = await parentUser((await db.user.findUnique({ where: { phone: "+998901112255" } }))!.id);
    expect((await P.childrenOf(mother)).map((c) => c.id)).toEqual([kid1.id]);
    expect(await P.childFor(mother, kid2.id)).toBeNull();
  });
  it("a disconnected link hides the child at once and keeps the history; reconnecting brings it back", async () => {
    const row = await db.parentStudent.findFirst({ where: { parent: { phone: PH1 }, studentId: kid2.id } });
    expect(await P.disconnectParent(teacher, row!.id)).toEqual({ ok: false, code: "forbidden" });
    expect((await P.disconnectParent(admin, row!.id)).ok).toBe(true);
    const parent = await parentUser(row!.parentId);
    expect(await P.childFor(parent, kid2.id)).toBeNull();
    expect((await P.childrenOf(parent)).map((c) => c.id)).toEqual([kid1.id]);
    const kept = await db.parentStudent.findUnique({ where: { id: row!.id } });
    expect(kept?.status).toBe("DISCONNECTED"); expect(kept?.disconnectedById).toBe(admin.id); expect(kept?.disconnectedAt).toBeTruthy();
    expect(await db.auditLog.count({ where: { action: "parent.unlink", entityId: kid2.id } })).toBe(1);
    expect((await P.reconnectParent(admin, row!.id)).ok).toBe(true);
    expect((await P.childFor(parent, kid2.id))?.id).toBe(kid2.id);
  });
  it("a deactivated child is hidden", async () => {
    const parent = await parentUser((await db.user.findUnique({ where: { phone: PH2 } }))!.id);
    expect((await P.childFor(parent, stranger.id))?.id).toBe(stranger.id);
    await db.user.update({ where: { id: stranger.id }, data: { status: "INACTIVE" } });
    expect(await P.childFor(parent, stranger.id)).toBeNull();
    await db.user.update({ where: { id: stranger.id }, data: { status: "ACTIVE" } });
  });
});

describe("who may list the parents of a student", () => {
  it("admin sees all including disconnected; a student sees nothing", async () => {
    expect((await P.parentsOfStudent(admin, kid1.id))?.length).toBe(2);
    expect(await P.parentsOfStudent(kid1, kid1.id)).toBeNull();
    expect(await P.parentsOfStudent({ id: "x", role: "PARENT" }, kid1.id)).toBeNull();
  });
  it("a teacher sees ACTIVE parents of their own groups' students, not others, and only while the setting allows", async () => {
    const mine = await P.parentsOfStudent(teacher, kid1.id);
    expect(mine?.map((p) => p.status)).toEqual(["ACTIVE", "ACTIVE"]);
    expect(await P.parentsOfStudent(teacher2, kid1.id)).toBeNull();
    const { saveNotifySettings, getNotifySettings } = await import("./notify-settings");
    await saveNotifySettings(admin, { ...(await getNotifySettings()), teacherSeesParentPhone: false });
    expect(await P.parentsOfStudent(teacher, kid1.id)).toBeNull();
    await saveNotifySettings(admin, { ...(await getNotifySettings()), teacherSeesParentPhone: true });
    expect((await P.parentsOfStudent(teacher, kid1.id))?.length).toBe(2);
  });
});

describe("read-only: writes are rejected", () => {
  it("can() says no to a parent for every action except reading a linked child and their own notifications / Telegram", () => {
    const parent = { id: "p1", role: "PARENT" } as const;
    const allowed = new Set(["child:read", "notification:own", "telegram:linkSelf"]);
    const src = fs.readFileSync("src/lib/permissions.ts", "utf8");
    const actions = [...src.slice(src.indexOf("export type Action"), src.indexOf(";", src.indexOf("export type Action"))).matchAll(/"([a-zA-Z]+:[a-zA-Z]+)"/g)].map((m) => m[1]!);
    expect(actions.length).toBeGreaterThan(20);
    for (const a of actions) {
      if (allowed.has(a)) continue;
      expect(perms.can(parent, a as never, { id: "p1", linkedChildIds: ["c1"], teacherId: "p1", memberIds: ["p1", "c1"], published: true } as never), a).toBe(false);
    }
    expect(perms.can(parent, "child:read", { id: "c1", linkedChildIds: ["c1"] })).toBe(true);
    expect(perms.can(parent, "child:read", { id: "c2", linkedChildIds: ["c1"] })).toBe(false);
    expect(perms.can({ id: "t", role: "TEACHER" }, "parent:manage")).toBe(false);
    expect(perms.can({ id: "s", role: "STUDENT" }, "parent:list", { groupTeacherIds: ["s"] })).toBe(false);
  });
  it("homework loaders refuse a parent", async () => {
    const parent = await parentUser((await db.user.findUnique({ where: { phone: PH1 } }))!.id);
    const a = await HW.createAssignment(teacher, { title: "T", description: "d", groupId: g1, courseId: null, lessonId: null, materialId: null, dueAt: new Date(NOW.getTime() + 86_400_000).toISOString(), maxScore: 10, allowLate: true, keepAttachmentIds: [], newFiles: [] } as never);
    if (!a.ok) throw new Error(a.code);
    await HW.setAssignmentStatus(teacher, a.id, "PUBLISHED", NOW);
    expect((await HW.submitWork(parent as never, a.id, { text: "hi", link: "", keepFileIds: [], newFiles: [] }, NOW)).ok).toBe(false);
    expect((await HW.gradeSubmission(parent as never, a.id, kid1.id, { score: 5, feedback: "" }, NOW)).ok).toBe(false);
    expect((await HW.studentAssignments(parent as never, NOW)).length).toBe(0);
    expect(await HW.studentAssignment(parent as never, a.id, NOW)).toBeNull();
    expect((await HW.createAssignment(parent as never, { title: "T", description: "d", groupId: g1 } as never)).ok).toBe(false);
  });
  it("homework files: a parent opens only their own child's files", async () => {
    const a = await db.assignment.findFirst({ where: { groupId: g1 } });
    const f = await db.assignmentAttachment.create({ data: { assignmentId: a!.id, storageKey: "h/x/y.pdf", originalName: "task.pdf", mimeType: "application/pdf", size: 10, kind: "PDF" } as never });
    const mine = await parentUser((await db.user.findUnique({ where: { phone: PH1 } }))!.id);
    const other = await parentUser((await db.user.findUnique({ where: { phone: PH2 } }))!.id); // parent of the stranger only
    expect((await HW.homeworkFile(mine as never, "a", f.id))?.id).toBe(f.id);
    expect(await HW.homeworkFile(other as never, "a", f.id)).toBeNull();
  });
});

describe("notifications to parents", () => {
  it("one in-app notice per parent, once per event (dedupe), and none after the link is gone", async () => {
    const told = await PN.notifyParentsOf(kid1.id, "ABSENCE_NOTICE", { student: "Kid One", group: "Group A", date: "2026-12-28", time: "09:00" }, "t:abs:1", { now: NOW });
    expect(told).toBe(2);
    expect(await PN.notifyParentsOf(kid1.id, "ABSENCE_NOTICE", { student: "Kid One" }, "t:abs:1", { now: NOW })).toBe(0);
    const p = await db.user.findUnique({ where: { phone: PH1 } });
    const n1 = await db.notification.findMany({ where: { userId: p!.id } });
    expect(n1.length).toBe(1);
    expect(JSON.parse(n1[0]!.payload).child).toBe(kid1.id);
    const other = await db.user.findUnique({ where: { phone: PH2 } });
    expect(await db.notification.count({ where: { userId: other!.id } })).toBe(0); // someone else's family
    expect(await db.notification.count({ where: { userId: kid2.id, type: "ABSENCE_NOTICE" } })).toBe(0);
  });
  it("respects the parentNotices setting", async () => {
    const { saveNotifySettings, getNotifySettings } = await import("./notify-settings");
    await saveNotifySettings(admin, { ...(await getNotifySettings()), parentNotices: false });
    expect(await PN.notifyParentsOf(kid1.id, "ABSENCE_NOTICE", { student: "x" }, "t:abs:2", { now: NOW })).toBe(0);
    await saveNotifySettings(admin, { ...(await getNotifySettings()), parentNotices: true });
  });
});

describe("weekly report", () => {
  it("has the right numbers for the last 7 days and nothing from other children", async () => {
    const sched = await db.groupSchedule.create({ data: { groupId: g1, weekday: 1, startTime: "09:00", endTime: "10:00" } });
    const row = (studentId: string, lessonDate: string, status: string, lateMinutes = 0) => db.attendance.create({ data: { studentId, groupId: g1, scheduleId: sched.id, lessonDate, startTime: "09:00", endTime: "10:00", status, lateMinutes } });
    await row(kid1.id, "2026-12-22", "PRESENT"); await row(kid1.id, "2026-12-24", "PRESENT", 10); await row(kid1.id, "2026-12-26", "ABSENT");
    await row(kid1.id, "2026-12-10", "ABSENT"); // outside the window
    await row(kid2.id, "2026-12-26", "PRESENT");
    const r = await PJ.weeklyReport(kid1.id, NOW);
    expect(r?.attendance).toEqual({ percent: 67, absent: 1, late: 1 });
    expect(r?.from).toBe("2026-12-22"); expect(r?.to).toBe("2026-12-28");
    expect(r?.homework.total).toBe(0);
    const pl = PJ.weeklyPayload(r!);
    expect(pl.rate).toBe("67%"); expect(pl.absent).toBe(1); expect(pl.quizAvg).toBe("–"); expect(pl.hwAvg).toBe("–");
    expect((await PJ.weeklyReport(kid2.id, NOW))?.attendance.percent).toBe(100);
    expect(await PJ.weeklyReport(admin.id, NOW)).toBeNull();
  });
  it("is sent once per week per parent on the chosen day", async () => {
    const { parentNotifyReady } = await import("./parent-core");
    expect(parentNotifyReady(at("2026-12-27T17:59:00"), 0, "18:00")).toBe(false);
    expect(parentNotifyReady(at("2026-12-27T18:00:00"), 0, "18:00")).toBe(true);
    expect(parentNotifyReady(at("2026-12-28T18:00:00"), 0, "18:00")).toBe(false);
    PJ.resetWeeklyMemo();
    const sunday = at("2026-12-27T19:00:00");
    const first = await PJ.runWeeklyReports(sunday);
    expect(first).toBeGreaterThanOrEqual(3);
    PJ.resetWeeklyMemo();
    expect(await PJ.runWeeklyReports(sunday)).toBe(0); // the ledger blocks a second send
    const p = await db.user.findUnique({ where: { phone: PH1 } });
    const w = await db.notification.findMany({ where: { userId: p!.id, type: "PARENT_WEEKLY" } });
    expect(w.length).toBe(2); // two children
  });
});
