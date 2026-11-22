import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseVocabPaste } from "./learn-validation";

/** Visibility, entitlement, progress and streak against a real (throw-away) SQLite database built from the migrations. */
const file = path.join(os.tmpdir(), `learn-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;

type U = { id: string; role: string; status: string; fullName: string };
let db: typeof import("./db")["db"];
let A: typeof import("./content-access");
let V: typeof import("./learn-views");
let n = 0;
const at = (iso: string) => new Date(`${iso}T09:00:00+05:00`);

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env, DATABASE_URL: process.env.DATABASE_URL }, stdio: "pipe" });
  db = (await import("./db")).db; A = await import("./content-access"); V = await import("./learn-views");
});
afterAll(async () => { await db.$disconnect(); for (const s of ["", "-journal"]) fs.rmSync(file + s, { force: true }); });

const user = async (role: string) => { n++; return (await db.user.create({ data: { role, fullName: `${role} ${n}`, phone: `+9989000${String(n).padStart(5, "0")}`, passwordHash: "x", status: "ACTIVE" } })) as unknown as U; };
const group = (teacherId: string | null, name = `G${++n}`) => db.group.create({ data: { name, teacherId, startDate: at("2026-01-01"), status: "ACTIVE" } });
const join = (studentId: string, groupId: string, status = "ACTIVE") => db.enrollment.create({ data: { studentId, groupId, status, joinedAt: at("2026-01-01") } });
const material = (createdById: string, o: Partial<{ status: string; visibility: string; groups: string[]; title: string; type: string }> = {}) =>
  db.material.create({ data: { title: o.title ?? `M${++n}`, type: o.type ?? "PDF", status: o.status ?? "PUBLISHED", visibility: o.visibility ?? "GROUPS", storagePath: "m/x/y.pdf", createdById, searchText: (o.title ?? "").toLowerCase(), groups: { create: (o.groups ?? []).map((groupId) => ({ groupId })) } } });
async function course(createdById: string, o: { status?: string; visibility?: string; groups?: string[]; lessons?: { status: string }[] } = {}) {
  const c = await db.course.create({ data: { title: `C${++n}`, status: o.status ?? "PUBLISHED", visibility: o.visibility ?? "GROUPS", createdById, groups: { create: (o.groups ?? []).map((groupId) => ({ groupId })) } } });
  const u = await db.courseUnit.create({ data: { courseId: c.id, title: "Unit 1", order: 0 } });
  const lessons = [];
  for (const [i, l] of (o.lessons ?? [{ status: "PUBLISHED" }, { status: "PUBLISHED" }]).entries()) lessons.push(await db.lesson.create({ data: { unitId: u.id, title: `L${i + 1}`, order: i, status: l.status } }));
  return { c, u, lessons };
}
const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

describe("who sees which course and material", () => {
  it("students: published + ALL, or published + one of their ACTIVE groups; never drafts, archived, other or left groups", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"), other = await user("STUDENT");
    const mine = await group(t.id), theirs = await group(t.id), left = await group(t.id);
    await join(s.id, mine.id); await join(s.id, left.id, "LEFT"); await join(other.id, theirs.id);
    const all = await material(t.id, { visibility: "ALL", title: "all" }), inMine = await material(t.id, { groups: [mine.id] }), inTheirs = await material(t.id, { groups: [theirs.id] });
    const inLeft = await material(t.id, { groups: [left.id] }), draft = await material(t.id, { status: "DRAFT", visibility: "ALL" }), archived = await material(t.id, { status: "ARCHIVED", visibility: "ALL" });
    const none = await material(t.id, { groups: [] });
    const seen = ids(await db.material.findMany({ where: await A.materialWhere(s as never), select: { id: true } }));
    expect(seen).toEqual(ids([all, inMine]));
    for (const hidden of [inTheirs, inLeft, draft, archived, none]) expect(seen).not.toContain(hidden.id);
    expect(ids(await db.material.findMany({ where: await A.materialWhere(other as never), select: { id: true } }))).toEqual(ids([all, inTheirs]));
    // courses follow the same rule
    const cAll = await course(t.id, { visibility: "ALL" }), cMine = await course(t.id, { groups: [mine.id] }), cTheirs = await course(t.id, { groups: [theirs.id] }), cDraft = await course(t.id, { status: "DRAFT", visibility: "ALL" });
    const courses = ids(await db.course.findMany({ where: await A.courseWhere(s as never), select: { id: true } }));
    expect(courses).toEqual(ids([cAll.c, cMine.c]));
    expect(courses).not.toContain(cTheirs.c.id); expect(courses).not.toContain(cDraft.c.id);
  });
  it("a student who leaves a group loses its content at once; archived groups give nothing", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT");
    const g = await group(t.id); const e = await join(s.id, g.id);
    const m = await material(t.id, { groups: [g.id] });
    expect(await A.accessibleMaterial(s as never, m.id)).not.toBeNull();
    await db.enrollment.update({ where: { id: e.id }, data: { status: "LEFT" } });
    expect(await A.accessibleMaterial(s as never, m.id)).toBeNull();
    await db.enrollment.update({ where: { id: e.id }, data: { status: "ACTIVE" } });
    await db.group.update({ where: { id: g.id }, data: { status: "ARCHIVED" } });
    expect(await A.accessibleMaterial(s as never, m.id)).toBeNull();
  });
  it("payment status never matters: an overdue student still sees everything", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"); const g = await group(t.id); const e = await join(s.id, g.id);
    await db.invoice.create({ data: { enrollmentId: e.id, studentId: s.id, groupId: g.id, periodStart: "2020-01-01", periodEnd: "2020-01-31", dueDate: "2020-01-01", amount: 450000, originalAmount: 450000 } });
    const m = await material(t.id, { groups: [g.id] }); const c = await course(t.id, { groups: [g.id] });
    expect(await A.accessibleMaterial(s as never, m.id)).not.toBeNull();
    expect(await A.accessibleCourse(s as never, c.c.id)).not.toBeNull();
  });
  it("staff: admin sees all, a teacher own content in any status plus published content of others", async () => {
    const a = await user("ADMIN"), t1 = await user("TEACHER"), t2 = await user("TEACHER");
    const own = await material(t1.id, { status: "DRAFT" }), othersPub = await material(t2.id), othersDraft = await material(t2.id, { status: "DRAFT" });
    const seen = ids(await db.material.findMany({ where: await A.materialWhere(t1 as never), select: { id: true } }));
    expect(seen).toContain(own.id); expect(seen).toContain(othersPub.id); expect(seen).not.toContain(othersDraft.id);
    expect(await A.accessibleMaterial(a as never, othersDraft.id)).not.toBeNull();
    expect(await A.accessibleMaterial(t1 as never, othersDraft.id)).toBeNull();
    const only = await A.assignableGroups(t1 as never); const g1 = await group(t1.id), g2 = await group(t2.id);
    const mine = (await A.assignableGroups(t1 as never)).map((g) => g.id);
    expect(mine).toContain(g1.id); expect(mine).not.toContain(g2.id); expect(only.length).toBeLessThanOrEqual(mine.length);
    expect((await A.assignableGroups(a as never)).map((g) => g.id)).toEqual(expect.arrayContaining([g1.id, g2.id]));
  });
  it("a file linked from a PUBLISHED lesson of a course the student may see is openable; otherwise not", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"), stranger = await user("STUDENT");
    const g = await group(t.id); await join(s.id, g.id);
    const hiddenAudio = await material(t.id, { groups: [], type: "AUDIO" });
    const { lessons, c } = await course(t.id, { groups: [g.id], lessons: [{ status: "PUBLISHED" }, { status: "DRAFT" }] });
    expect(await A.accessibleMaterial(s as never, hiddenAudio.id)).toBeNull();
    await db.lessonMaterial.create({ data: { lessonId: lessons[1]!.id, materialId: hiddenAudio.id } }); // linked from a DRAFT lesson only
    expect(await A.accessibleMaterial(s as never, hiddenAudio.id)).toBeNull();
    await db.lessonMaterial.create({ data: { lessonId: lessons[0]!.id, materialId: hiddenAudio.id } });
    expect(await A.accessibleMaterial(s as never, hiddenAudio.id)).not.toBeNull();
    expect(await A.accessibleMaterial(stranger as never, hiddenAudio.id)).toBeNull(); // not in the group
    await db.course.update({ where: { id: c.id }, data: { status: "DRAFT" } });
    expect(await A.accessibleMaterial(s as never, hiddenAudio.id)).toBeNull(); // course unpublished
  });
  it("lessons: students never get a draft lesson, staff can open drafts they may edit", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"); const g = await group(t.id); await join(s.id, g.id);
    const { lessons } = await course(t.id, { groups: [g.id], lessons: [{ status: "PUBLISHED" }, { status: "DRAFT" }] });
    expect(await A.accessibleLesson(s as never, lessons[0]!.id)).not.toBeNull();
    expect(await A.accessibleLesson(s as never, lessons[1]!.id)).toBeNull();
    expect(await A.accessibleLesson(t as never, lessons[1]!.id)).not.toBeNull();
  });
});

describe("library, views, progress and streak", () => {
  it("search is apostrophe- and case-insensitive; filters and sorting work", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"); const g = await group(t.id); await join(s.id, g.id);
    const m = await db.material.create({ data: { title: "Oʻzbek Grammar Guide", type: "PDF", category: "GUIDE", skill: "GRAMMAR", level: "B1", language: "UZ", status: "PUBLISHED", visibility: "ALL", createdById: t.id, searchText: "o'zbek grammar guide", viewCount: 5 } });
    await db.material.create({ data: { title: "Listening set", type: "AUDIO", category: "AUDIO", skill: "LISTENING", level: "A2", status: "PUBLISHED", visibility: "ALL", createdById: t.id, searchText: "listening set", viewCount: 9 } });
    expect((await V.libraryList(s as never, { q: "O'ZBEK" })).rows.map((r) => r.id)).toEqual([m.id]);
    expect((await V.libraryList(s as never, { q: "oʻzbek" })).rows.map((r) => r.id)).toEqual([m.id]);
    expect((await V.libraryList(s as never, { skill: "LISTENING" })).rows.every((r) => r.skill === "LISTENING")).toBe(true);
    expect((await V.libraryList(s as never, { level: "B1", language: "UZ", category: "GUIDE", type: "PDF" })).rows.map((r) => r.id)).toEqual([m.id]);
    const byViews = (await V.libraryList(s as never, { sort: "views" })).rows.map((r) => r.viewCount);
    expect(byViews).toEqual([...byViews].sort((a, b) => b - a));
  });
  it("a student's view counts once per day; staff views do not count", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"), s2 = await user("STUDENT");
    const m = await material(t.id, { visibility: "ALL" });
    await V.materialPage(s as never, m, at("2026-03-10")); await V.materialPage(s as never, m, at("2026-03-10"));
    expect((await db.material.findUnique({ where: { id: m.id } }))!.viewCount).toBe(1);
    await V.materialPage(s as never, m, at("2026-03-11")); await V.materialPage(s2 as never, m, at("2026-03-11")); await V.materialPage(t as never, m, at("2026-03-11"));
    expect((await db.material.findUnique({ where: { id: m.id } }))!.viewCount).toBe(3);
  });
  it("completing lessons updates course progress, 'continue learning' and the study streak", async () => {
    const t = await user("TEACHER"), s = await user("STUDENT"); const g = await group(t.id); await join(s.id, g.id);
    const { c, lessons } = await course(t.id, { groups: [g.id], lessons: [{ status: "PUBLISHED" }, { status: "PUBLISHED" }, { status: "DRAFT" }] });
    expect((await V.studentCourses(s as never)).find((x) => x.id === c.id)).toMatchObject({ lessons: 2, done: 0, percent: 0 }); // the draft lesson is not counted
    await V.studentLesson(s as never, lessons[0]!.id, at("2026-03-10")); // opening records progress
    expect((await V.continueLearning(s as never))?.lessonId).toBe(lessons[0]!.id);
    const r = await V.markComplete(s.id, lessons[0]!.id, at("2026-03-10"));
    expect(r).toEqual({ done: 1, total: 2, percent: 50 });
    expect((await V.studentCourses(s as never)).find((x) => x.id === c.id)!.percent).toBe(50);
    expect((await V.studentCourse(s as never, c.id))!.nextLessonId).toBe(lessons[1]!.id);
    expect(await V.continueLearning(s as never)).toBeNull(); // the opened lesson is finished now
    // streak: a completed lesson counts a day; 4 minutes alone does not; 5 minutes does
    expect(await V.learningStreak(s.id, at("2026-03-10"))).toBe(1);
    await db.studyActivity.create({ data: { userId: s.id, date: "2026-03-11", seconds: 299 } });
    expect(await V.learningStreak(s.id, at("2026-03-11"))).toBe(1); // today not counted yet, yesterday is
    await db.studyActivity.update({ where: { userId_date: { userId: s.id, date: "2026-03-11" } }, data: { seconds: 300 } });
    expect(await V.learningStreak(s.id, at("2026-03-11"))).toBe(2);
    expect(await V.learningStreak(s.id, at("2026-03-13"))).toBe(0); // two days without study
  });
  it("group learning table shows each student's unit progress and last activity", async () => {
    await db.course.deleteMany({}); // courses visible to ALL students (from earlier tests) would also show up in this group
    const t = await user("TEACHER"), s1 = await user("STUDENT"), s2 = await user("STUDENT"); const g = await group(t.id); await join(s1.id, g.id); await join(s2.id, g.id);
    const { lessons } = await course(t.id, { groups: [g.id] });
    await V.markComplete(s1.id, lessons[0]!.id, at("2026-03-10")); await V.markComplete(s1.id, lessons[1]!.id, at("2026-03-10"));
    const d = await V.groupLearning(g.id);
    const rows = d.courses[0]!.students;
    expect(rows.find((r) => r.studentId === s1.id)).toMatchObject({ percent: 100, units: [100] });
    expect(rows.find((r) => r.studentId === s2.id)).toMatchObject({ percent: 0, lastActive: null });
    const tl = await V.teacherLearning(t.id);
    expect(tl.find((x) => x.id === g.id)).toMatchObject({ courses: 1, students: 2, percent: 50 });
  });
});

describe("vocabulary paste", () => {
  it("accepts tab, semicolon and comma separated rows and skips empty lines", () => {
    expect(parseVocabPaste("apple\tolma\tяблоко\tAn apple a day\n\npear;nok;груша\ncat - mushuk")).toEqual([
      { word: "apple", translationUz: "olma", translationRu: "яблоко", example: "An apple a day" },
      { word: "pear", translationUz: "nok", translationRu: "груша", example: "" },
      { word: "cat", translationUz: "mushuk", translationRu: "", example: "" },
    ]);
    expect(parseVocabPaste("")).toEqual([]);
    expect(parseVocabPaste("x\n".repeat(400)).length).toBe(300);
  });
});
