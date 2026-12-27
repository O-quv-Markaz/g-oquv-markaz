import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestSchema } from "../test/test-db";

/** Homework against a real (throw-away) PostgreSQL schema built from the migrations. */
const testDb = createTestSchema("homework");
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "hw-storage-"));
process.env.DATABASE_URL = testDb.url;
process.env.STORAGE_DIR = storageDir;

type Db = typeof import("./db")["db"];
let db: Db;
let H: typeof import("./homework-db");
let admin: { id: string; role: string }, t1: { id: string; role: string }, t2: { id: string; role: string };
let s1: { id: string; role: string }, s2: { id: string; role: string }, s3: { id: string; role: string };
let gA = "", gB = "", n = 0;
const at = (iso: string) => new Date(`${iso}+05:00`);
const NOW = at("2026-12-28T10:00:00");
const FUTURE = at("2026-12-30T18:00:00");
const PAST = at("2026-12-27T18:00:00");
const none = { keepAttachmentIds: [] as string[], newFiles: [] as { key: string; name: string }[] };

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db;
  H = await import("./homework-db");
  const mk = async (role: string, name: string) => ({ id: (await db.user.create({ data: { role, fullName: name, phone: `+99890300${String(++n).padStart(4, "0")}`, passwordHash: "x" } })).id, role });
  admin = await mk("ADMIN", "Admin"); t1 = await mk("TEACHER", "Teacher One"); t2 = await mk("TEACHER", "Teacher Two");
  s1 = await mk("STUDENT", "Student One"); s2 = await mk("STUDENT", "Student Two"); s3 = await mk("STUDENT", "Student Three");
  gA = (await db.group.create({ data: { name: "Group A", teacherId: t1.id, startDate: NOW } })).id;
  gB = (await db.group.create({ data: { name: "Group B", teacherId: t2.id, startDate: NOW } })).id;
  for (const [s, g] of [[s1, gA], [s2, gA], [s3, gB]] as const) await db.enrollment.create({ data: { studentId: s.id, groupId: g, joinedAt: NOW } });
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); fs.rmSync(storageDir, { recursive: true, force: true }); });

const input = (groupId: string, over: Partial<Parameters<typeof H.createAssignment>[1]> = {}) => ({ title: "Unit 3 homework", description: "Do exercises 1-5", groupId, courseId: null, lessonId: null, materialId: null, dueAt: FUTURE, maxScore: 100, allowLate: true, ...none, ...over });
async function published(over: Partial<Parameters<typeof H.createAssignment>[1]> = {}, groupId = gA, by = t1) {
  const r = await H.createAssignment(by, input(groupId, over));
  if (!r.ok) throw new Error(`create failed: ${r.code}`);
  const p = await H.setAssignmentStatus(by, r.id, "PUBLISHED", NOW);
  if (!p.ok) throw new Error(`publish failed: ${p.code}`);
  return r.id;
}
/** a stored upload as the upload route would leave it */
function upload(ownerId: string, ext = "pdf") {
  const key = `h/${ownerId}/${[...Array(32)].map(() => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("")}.${ext}`;
  fs.mkdirSync(path.join(storageDir, path.dirname(key)), { recursive: true });
  fs.writeFileSync(path.join(storageDir, key), "%PDF-1.4 test");
  return { key, name: `work-${++n}.${ext}` };
}
const send = (id: string, who = s1, over: Partial<Parameters<typeof H.submitWork>[2]> = {}, now = NOW) => H.submitWork(who, id, { text: "My answer", link: "", keepFileIds: [], newFiles: [], ...over }, now);

describe("permissions", () => {
  it("a teacher assigns only to their own groups, the admin to any, nobody to an archived group", async () => {
    expect((await H.createAssignment(t1, input(gA))).ok).toBe(true);
    expect(await H.createAssignment(t1, input(gB))).toEqual({ ok: false, code: "forbidden" });
    expect((await H.createAssignment(admin, input(gB))).ok).toBe(true);
    expect(await H.createAssignment(s1, input(gA))).toEqual({ ok: false, code: "forbidden" });
    const arch = await db.group.create({ data: { name: "Old", teacherId: t1.id, status: "ARCHIVED", startDate: NOW } });
    expect(await H.createAssignment(t1, input(arch.id))).toEqual({ ok: false, code: "invalid" });
  });
  it("another teacher cannot edit, publish, delete, read or grade; the group's teacher and the admin can", async () => {
    const id = await published();
    await send(id, s1);
    expect(await H.updateAssignment(t2, id, input(gA))).toEqual({ ok: false, code: "notFound" });
    expect(await H.setAssignmentStatus(t2, id, "CLOSED", NOW)).toEqual({ ok: false, code: "notFound" });
    expect(await H.deleteAssignment(t2, id)).toEqual({ ok: false, code: "notFound" });
    expect(await H.assignmentForStaff(t2, id, NOW)).toBeNull();
    expect(await H.submissionForReview(t2, id, s1.id)).toBeNull();
    expect(await H.gradeSubmission(t2, id, s1.id, { score: 50, feedback: "" }, NOW)).toEqual({ ok: false, code: "notFound" });
    expect(await H.assignmentForStaff(t1, id, NOW)).not.toBeNull();
    expect(await H.assignmentForStaff(admin, id, NOW)).not.toBeNull();
    expect((await H.gradeSubmission(admin, id, s1.id, { score: 50, feedback: "" }, NOW)).ok).toBe(true);
  });
  it("students see only published assignments of their own ACTIVE group, and never another student's work", async () => {
    const draft = (await H.createAssignment(t1, input(gA))) as { id: string };
    const id = await published();
    expect(await H.studentAssignment(s1, draft.id, NOW)).toBeNull(); // draft
    expect(await H.studentAssignment(s3, id, NOW)).toBeNull(); // other group: same answer as "missing"
    expect((await H.studentAssignment(s1, id, NOW))?.assignment.id).toBe(id);
    expect((await H.studentAssignments(s3, NOW)).some((r) => r.id === id)).toBe(false);
    expect(await send(id, s3)).toEqual({ ok: false, code: "notFound" });
    await send(id, s1);
    const mine = await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s1.id } });
    expect((await H.studentAssignment(s2, id, NOW))?.submission).toBeNull(); // s2 sees the assignment but not s1's submission
    await db.enrollment.updateMany({ where: { studentId: s2.id, groupId: gA }, data: { status: "LEFT" } });
    expect(await H.studentAssignment(s2, id, NOW)).toBeNull(); // left the group: no access any more
    await db.enrollment.updateMany({ where: { studentId: s2.id, groupId: gA }, data: { status: "ACTIVE" } });
    expect(mine.studentId).toBe(s1.id);
  });
  it("homework files: staff of the group and the owner only", async () => {
    const f = upload(s1.id);
    const id = await published();
    expect((await send(id, s1, { newFiles: [f] })).ok).toBe(true);
    const att = await db.submissionAttachment.findFirstOrThrow({ where: { storageKey: f.key } });
    expect(await H.homeworkFile(s1, "s", att.id)).not.toBeNull();
    expect(await H.homeworkFile(s2, "s", att.id)).toBeNull();
    expect(await H.homeworkFile(t2, "s", att.id)).toBeNull();
    expect(await H.homeworkFile(t1, "s", att.id)).not.toBeNull();
    expect(await H.homeworkFile(admin, "s", att.id)).not.toBeNull();
    const tf = upload(t1.id);
    const id2 = (await H.createAssignment(t1, input(gA, { newFiles: [tf] }))) as { id: string };
    const ta = await db.assignmentAttachment.findFirstOrThrow({ where: { assignmentId: id2.id } });
    expect(await H.homeworkFile(s1, "a", ta.id)).toBeNull(); // still a draft
    await H.setAssignmentStatus(t1, id2.id, "PUBLISHED", NOW);
    expect(await H.homeworkFile(s1, "a", ta.id)).not.toBeNull();
    expect(await H.homeworkFile(s3, "a", ta.id)).toBeNull();
  });
  it("uploaded keys must be the caller's own, existing and unused", async () => {
    const id = await published();
    const other = upload(s2.id);
    expect(await send(id, s1, { newFiles: [other] })).toEqual({ ok: false, code: "badFile" }); // someone else's upload
    expect(await send(id, s1, { newFiles: [{ key: `h/${s1.id}/${"a".repeat(32)}.pdf`, name: "x.pdf" }] })).toEqual({ ok: false, code: "badFile" }); // not in storage
    expect(await send(id, s1, { newFiles: [{ key: "../etc/passwd", name: "x" }] })).toEqual({ ok: false, code: "badFile" });
    const mine = upload(s1.id);
    expect((await send(id, s1, { newFiles: [mine] })).ok).toBe(true);
    const id2 = await published();
    expect(await send(id2, s1, { newFiles: [mine] })).toEqual({ ok: false, code: "badFile" }); // a key is attached once
  });
});

describe("deadline and lateness", () => {
  it("on time, exactly at the deadline, late (allowed), late (not allowed), closed, draft", async () => {
    const id = await published({ dueAt: FUTURE });
    expect(await send(id, s1)).toMatchObject({ ok: true, isLate: false });
    expect((await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s1.id } })).status).toBe("SUBMITTED");
    expect(await send(id, s2, {}, FUTURE)).toMatchObject({ ok: true, isLate: false }); // the deadline itself is on time
    const late = await published({ dueAt: PAST, allowLate: true });
    expect(await send(late, s1)).toMatchObject({ ok: true, isLate: true });
    expect((await db.submission.findFirstOrThrow({ where: { assignmentId: late, studentId: s1.id } })).status).toBe("LATE");
    const strict = await published({ dueAt: PAST, allowLate: false });
    expect(await send(strict, s1)).toEqual({ ok: false, code: "pastDeadline" });
    const noDue = await published({ dueAt: null });
    expect(await send(noDue, s1, {}, at("2030-01-01T00:00:00"))).toMatchObject({ ok: true, isLate: false });
    const closed = await published();
    await H.setAssignmentStatus(t1, closed, "CLOSED", NOW);
    expect(await send(closed, s1)).toEqual({ ok: false, code: "closed" });
    const draft = (await H.createAssignment(t1, input(gA))) as { id: string };
    expect(await send(draft.id, s1)).toEqual({ ok: false, code: "notFound" });
  });
  it("an empty submission is refused; a link must be http(s)", async () => {
    const id = await published();
    expect(await send(id, s1, { text: "  ", link: "" })).toEqual({ ok: false, code: "empty" });
    expect(await send(id, s1, { text: "", link: "javascript:alert(1)" })).toEqual({ ok: false, code: "badLink" });
    expect((await send(id, s1, { text: "", link: "https://docs.example.com/x" })).ok).toBe(true);
  });
});

describe("resubmission keeps the history", () => {
  it("one row per student; resubmitting before grading adds a revision, keeps the first time and the removed files", async () => {
    const id = await published();
    const f1 = upload(s1.id), f2 = upload(s1.id);
    expect((await send(id, s1, { text: "v1", newFiles: [f1] })).ok).toBe(true);
    const first = await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s1.id }, include: { attachments: true } });
    const att1 = first.attachments[0]!;
    const later = new Date(NOW.getTime() + 3_600_000);
    expect(await send(id, s1, { text: "v2", keepFileIds: [], newFiles: [f2] }, later)).toMatchObject({ ok: true, revisionNo: 2 });
    expect(await db.submission.count({ where: { assignmentId: id, studentId: s1.id } })).toBe(1);
    const now = await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s1.id }, include: { attachments: true, revisions: { orderBy: { revisionNo: "asc" } } } });
    expect(now.textAnswer).toBe("v2");
    expect(now.firstSubmittedAt.getTime()).toBe(NOW.getTime());
    expect(now.submittedAt.getTime()).toBe(later.getTime());
    expect(now.revisions.map((r) => r.textAnswer)).toEqual(["v1", "v2"]); // history kept
    expect(now.attachments.find((a) => a.id === att1.id)?.removedAt).not.toBeNull(); // old file flagged, not deleted
    expect(fs.existsSync(path.join(storageDir, f1.key))).toBe(true);
    const view = await H.studentAssignment(s1, id, later);
    expect(view?.submission?.attachments.map((a) => a.storageKey)).toEqual([f2.key]); // the student sees the current files only
    // keeping an old file keeps it
    const kept = view!.submission!.attachments[0]!;
    await send(id, s1, { text: "v3", keepFileIds: [kept.id] }, later);
    expect((await db.submissionAttachment.findUniqueOrThrow({ where: { id: kept.id } })).removedAt).toBeNull();
  });
  it("cannot resubmit once graded; after the teacher returns it the student can, and it is judged against the deadline again", async () => {
    const id = await published({ dueAt: at("2026-12-28T12:00:00") });
    await send(id, s1);
    await H.gradeSubmission(t1, id, s1.id, { score: 70, feedback: "ok" }, NOW);
    expect(await send(id, s1, { text: "again" })).toEqual({ ok: false, code: "graded" });
    expect(await H.returnSubmission(t1, id, s1.id, "  ", NOW)).toEqual({ ok: false, code: "feedbackRequired" });
    expect((await H.returnSubmission(t1, id, s1.id, "Please fix part 2", NOW)).ok).toBe(true);
    const ret = await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s1.id } });
    expect(ret).toMatchObject({ status: "RETURNED", score: null, feedback: "Please fix part 2" });
    expect(await H.gradeSubmission(t1, id, s1.id, { score: 80, feedback: "" }, NOW)).toEqual({ ok: false, code: "returned" });
    expect(await send(id, s1, { text: "fixed" }, at("2026-12-28T11:00:00"))).toMatchObject({ ok: true, isLate: false, revisionNo: 2 });
    const lateAgain = await published({ dueAt: at("2026-12-28T10:30:00") });
    await send(lateAgain, s2); await H.returnSubmission(t1, lateAgain, s2.id, "redo", NOW);
    expect(await send(lateAgain, s2, { text: "fixed" }, at("2026-12-28T11:00:00"))).toMatchObject({ ok: true, isLate: true });
  });
});

describe("score limits and audit", () => {
  it("the score is a whole number from 0 to the maximum, checked on the server", async () => {
    const id = await published({ maxScore: 20 });
    await send(id, s1);
    for (const bad of [21, 100, -1, 1.5, "15", null, NaN]) expect((await H.gradeSubmission(t1, id, s1.id, { score: bad, feedback: "" }, NOW)).ok).toBe(false);
    expect(await H.gradeSubmission(t1, id, s1.id, { score: 21, feedback: "" }, NOW)).toEqual({ ok: false, code: "scoreTooHigh" });
    expect(await H.gradeSubmission(t1, id, s1.id, { score: -1, feedback: "" }, NOW)).toEqual({ ok: false, code: "scoreInvalid" });
    expect((await H.gradeSubmission(t1, id, s1.id, { score: 20, feedback: "perfect" }, NOW)).ok).toBe(true);
    expect((await H.gradeSubmission(t1, id, s1.id, { score: 0, feedback: "" }, NOW)).ok).toBe(true); // zero is a valid score
    expect(await H.gradeSubmission(t1, id, s3.id, { score: 5, feedback: "" }, NOW)).toEqual({ ok: false, code: "notSubmitted" });
  });
  it("the maximum cannot be lowered below a grade already given", async () => {
    const id = await published({ maxScore: 100 });
    await send(id, s1); await H.gradeSubmission(t1, id, s1.id, { score: 90, feedback: "" }, NOW);
    expect(await H.updateAssignment(t1, id, input(gA, { maxScore: 50 }))).toEqual({ ok: false, code: "scoreBelowGraded" });
    expect((await H.updateAssignment(t1, id, input(gA, { maxScore: 120 }))).ok).toBe(true);
  });
  it("grading and regrading are audited with the previous score; the student is notified", async () => {
    const id = await published();
    await send(id, s2);
    await H.gradeSubmission(t1, id, s2.id, { score: 60, feedback: "good" }, NOW);
    await H.gradeSubmission(t1, id, s2.id, { score: 75, feedback: "better" }, NOW);
    const sub = await db.submission.findFirstOrThrow({ where: { assignmentId: id, studentId: s2.id } });
    const logs = await db.auditLog.findMany({ where: { entityId: sub.id, entityType: "Submission" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["homework.grade", "homework.regrade"]);
    expect(logs.every((l) => l.actorId === t1.id)).toBe(true);
    expect(JSON.parse(logs[1]!.metadata)).toMatchObject({ score: 75, previousScore: 60, assignmentId: id });
    expect((await db.notification.findMany({ where: { userId: s2.id, type: "HOMEWORK_GRADED" } })).length).toBe(2);
  });
  it("create, publish, close, reopen and delete are audited", async () => {
    const r = (await H.createAssignment(t1, input(gA))) as { id: string };
    await H.setAssignmentStatus(t1, r.id, "PUBLISHED", NOW); await H.setAssignmentStatus(t1, r.id, "CLOSED", NOW); await H.setAssignmentStatus(t1, r.id, "PUBLISHED", NOW);
    const acts = (await db.auditLog.findMany({ where: { entityType: "Assignment", entityId: r.id }, orderBy: { createdAt: "asc" } })).map((l) => l.action);
    expect(acts).toEqual(["homework.create", "homework.publish", "homework.close", "homework.reopen"]);
  });
});

describe("XP", () => {
  // own group and fresh students: the daily XP cap of other tests must not interfere
  let gC = "", x1: { id: string; role: string }, x2: { id: string; role: string };
  beforeAll(async () => {
    gC = (await db.group.create({ data: { name: "Group C", teacherId: t1.id, startDate: NOW } })).id;
    const mk = async (name: string) => ({ id: (await db.user.create({ data: { role: "STUDENT", fullName: name, phone: `+99890400${String(++n).padStart(4, "0")}`, passwordHash: "x" } })).id, role: "STUDENT" });
    x1 = await mk("Xp One"); x2 = await mk("Xp Two");
    for (const x of [x1, x2]) await db.enrollment.create({ data: { studentId: x.id, groupId: gC, joinedAt: NOW } });
  });
  const xpRows = (studentId: string, assignmentId: string) => db.xpEvent.findMany({ where: { userId: studentId, source: "HOMEWORK", dedupeKey: { contains: assignmentId } } });
  it("an on-time graded homework gives XP once, whatever happens next", async () => {
    const id = await published({ maxScore: 100 }, gC);
    await send(id, x1);
    expect(await xpRows(x1.id, id)).toHaveLength(0); // not before it is graded
    expect(await H.gradeSubmission(t1, id, x1.id, { score: 100, feedback: "" }, NOW)).toMatchObject({ ok: true, xp: 20 }); // 10 + 10 for a full score
    expect(await H.gradeSubmission(t1, id, x1.id, { score: 40, feedback: "" }, NOW)).toMatchObject({ ok: true, xp: 0 }); // regrade
    await H.returnSubmission(t1, id, x1.id, "redo", NOW);
    await send(id, x1, { text: "again" });
    expect(await H.gradeSubmission(t1, id, x1.id, { score: 90, feedback: "" }, NOW)).toMatchObject({ ok: true, xp: 0 }); // return + resubmit + grade again
    expect(await xpRows(x1.id, id)).toHaveLength(1);
    expect((await db.userStats.findUniqueOrThrow({ where: { userId: x1.id } })).totalXp).toBe(20);
  });
  it("the amount scales with the score (10..20); late work and ungraded work give none", async () => {
    const id = await published({ maxScore: 10 }, gC);
    await send(id, x1); await send(id, x2);
    expect(await H.gradeSubmission(t1, id, x1.id, { score: 0, feedback: "" }, NOW)).toMatchObject({ xp: 10 });
    expect(await H.gradeSubmission(t1, id, x2.id, { score: 5, feedback: "" }, NOW)).toMatchObject({ xp: 15 });
    const late = await published({ dueAt: PAST }, gC);
    await send(late, x2);
    expect(await H.gradeSubmission(t1, late, x2.id, { score: 10, feedback: "" }, NOW)).toMatchObject({ ok: true, xp: 0 });
    expect(await xpRows(x2.id, late)).toHaveLength(0);
  });
  it("two grades at the same moment still give XP once", async () => {
    const id = await published({ maxScore: 50 }, gC);
    await send(id, x2);
    const rs = await Promise.all([1, 2, 3].map(() => H.gradeSubmission(t1, id, x2.id, { score: 50, feedback: "" }, NOW)));
    expect(rs.reduce((t, r) => t + (r.ok ? r.xp : 0), 0)).toBe(20);
    expect(await xpRows(x2.id, id)).toHaveLength(1);
  });
});

describe("lists, queue, stats, progress", () => {
  it("teacher list counts submitted / to review per assignment; admin sees all, a teacher only their own groups", async () => {
    const id = await published({ title: "Counting" });
    await send(id, s1); await send(id, s2); await H.gradeSubmission(t1, id, s2.id, { score: 80, feedback: "" }, NOW);
    const row = (await H.staffAssignments(t1, {})).find((r) => r.id === id)!;
    expect(row).toMatchObject({ students: 2, submitted: 2, toReview: 1, graded: 1 });
    expect((await H.staffAssignments(t2, {})).some((r) => r.id === id)).toBe(false);
    expect((await H.staffAssignments(admin, { teacherId: t1.id })).some((r) => r.id === id)).toBe(true);
    expect((await H.staffAssignments(admin, { teacherId: t2.id })).some((r) => r.id === id)).toBe(false);
    expect((await H.staffAssignments(admin, { groupId: gA, q: "counting" })).map((r) => r.id)).toContain(id);
    expect(await H.staffAssignments(s1, {})).toEqual([]);
  });
  it("the queue lists everyone in the group: to review first, then missing, graded last", async () => {
    const id = await published({ dueAt: PAST });
    await send(id, s1);
    const d = (await H.assignmentForStaff(t1, id, NOW))!;
    expect(d.queue.map((q) => [q.name, q.state])).toEqual([["Student One", "TO_REVIEW"], ["Student Two", "MISSING"]]);
    expect(d.queue[0]).toMatchObject({ isLate: true });
    expect(d.queue[1]).toMatchObject({ overdue: true });
    expect(d.counts).toMatchObject({ students: 2, submitted: 1, toReview: 1 });
    expect((await H.submissionForReview(t1, id, s2.id))?.submission).toBeNull();
  });
  it("student list: things to do first (nearest deadline on top), then waiting, graded", async () => {
    const a = await published({ title: "far", dueAt: at("2027-02-01T10:00:00") }), b = await published({ title: "near", dueAt: at("2026-12-29T10:00:00") }), c = await published({ title: "done", dueAt: at("2026-12-29T09:00:00") });
    await send(c, s3 as typeof s1, {}, NOW).catch(() => undefined);
    await send(c, s1); await H.gradeSubmission(t1, c, s1.id, { score: 90, feedback: "" }, NOW);
    const list = await H.studentAssignments(s1, NOW);
    const idx = (id: string) => list.findIndex((r) => r.id === id);
    expect(idx(b)).toBeLessThan(idx(a));
    expect(idx(a)).toBeLessThan(idx(c));
    expect(list[idx(c)]).toMatchObject({ status: "GRADED", score: 90 });
  });
  it("stats and the student profile figures", async () => {
    const st = await H.homeworkStats(t1, NOW);
    expect(st.weekAssigned).toBeGreaterThan(0);
    expect(st.toReview).toBeGreaterThanOrEqual(0);
    expect(st.weekSubmitRate === null || (st.weekSubmitRate >= 0 && st.weekSubmitRate <= 100)).toBe(true);
    const p = await H.homeworkProgressOf(s1.id);
    expect(p.total).toBeGreaterThan(0);
    expect(p.submitted).toBeLessThanOrEqual(p.total);
    expect(p.averagePercent).not.toBeNull();
    expect((await H.homeworkProgressOf(s3.id)).total).toBeGreaterThanOrEqual(0);
  });
  it("only an untouched draft can be deleted", async () => {
    const d = (await H.createAssignment(t1, input(gA))) as { id: string };
    expect((await H.deleteAssignment(t1, d.id)).ok).toBe(true);
    const id = await published();
    expect(await H.deleteAssignment(t1, id)).toEqual({ ok: false, code: "badStatus" });
    await send(id, s1);
    expect(await H.setAssignmentStatus(t1, id, "DRAFT", NOW)).toEqual({ ok: false, code: "hasSubmissions" });
  });
  it("publishing notifies the group's students only (and only the first time)", async () => {
    const before = await db.notification.count({ where: { type: "HOMEWORK_ASSIGNED", userId: s3.id } });
    const id = await published({ title: "Notify me" });
    const mine = await db.notification.findMany({ where: { type: "HOMEWORK_ASSIGNED", userId: s1.id } });
    expect(mine.some((x) => JSON.parse(x.payload).id === id)).toBe(true);
    expect(await db.notification.count({ where: { type: "HOMEWORK_ASSIGNED", userId: s3.id } })).toBe(before);
    await H.setAssignmentStatus(t1, id, "CLOSED", NOW); await H.setAssignmentStatus(t1, id, "PUBLISHED", NOW);
    expect((await db.notification.findMany({ where: { type: "HOMEWORK_ASSIGNED", userId: s1.id } })).filter((x) => JSON.parse(x.payload).id === id)).toHaveLength(1);
  });
});
