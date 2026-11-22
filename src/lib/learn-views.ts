import "server-only";
import type { Prisma } from "@prisma/client";
import { addDays } from "./billing-core";
import { accessibleLesson, courseWhere, materialWhere } from "./content-access";
import { db } from "./db";
import { computeStreak, dayCounts, parseBlocks, percentOf } from "./learn-core";
import { searchTextOf } from "./learn-core";
import { localDateKey } from "./schedule";
import type { CurrentUser } from "./session";

// ---------------------------------------------------------------- study streak and activity (students)
/** Local days on which the student studied ≥ 5 minutes OR completed a lesson, newest first, last ~year. */
export async function countedDays(studentId: string, today: string): Promise<string[]> {
  const from = addDays(today, -400);
  const [acts, done] = await Promise.all([
    db.studyActivity.findMany({ where: { userId: studentId, date: { gte: from } }, select: { date: true, seconds: true } }),
    db.lessonProgress.findMany({ where: { studentId, completedAt: { gte: new Date(`${from}T00:00:00+05:00`) } }, select: { completedAt: true } }),
  ]);
  const lessons = new Map<string, number>();
  for (const d of done) { const k = localDateKey(d.completedAt!); lessons.set(k, (lessons.get(k) ?? 0) + 1); }
  const secs = new Map(acts.map((a) => [a.date, a.seconds]));
  return [...new Set([...secs.keys(), ...lessons.keys()])].filter((day) => dayCounts({ seconds: secs.get(day) ?? 0, lessonsCompleted: lessons.get(day) ?? 0 }));
}
export async function learningStreak(studentId: string, now: Date): Promise<number> {
  const today = localDateKey(now);
  return computeStreak(await countedDays(studentId, today), today);
}
export async function secondsToday(studentId: string, now: Date): Promise<number> {
  return (await db.studyActivity.findUnique({ where: { userId_date: { userId: studentId, date: localDateKey(now) } } }))?.seconds ?? 0;
}

// ---------------------------------------------------------------- courses
export interface CourseCard { id: string; title: string; description: string; level: string | null; language: string; coverPath: string | null; status: string; lessons: number; done: number; percent: number }

async function progressByCourse(studentId: string, courseIds: string[]) {
  const lessons = await db.lesson.findMany({ where: { status: "PUBLISHED", unit: { courseId: { in: courseIds } } }, select: { id: true, unit: { select: { courseId: true } } } });
  const prog = await db.lessonProgress.findMany({ where: { studentId, completedAt: { not: null }, lessonId: { in: lessons.map((l) => l.id) } }, select: { lessonId: true } });
  const doneIds = new Set(prog.map((p) => p.lessonId));
  const by = new Map<string, { total: number; done: number }>();
  for (const l of lessons) { const e = by.get(l.unit.courseId) ?? { total: 0, done: 0 }; e.total++; if (doneIds.has(l.id)) e.done++; by.set(l.unit.courseId, e); }
  return by;
}

export async function studentCourses(user: CurrentUser): Promise<CourseCard[]> {
  const courses = await db.course.findMany({ where: await courseWhere(user), orderBy: { updatedAt: "desc" } });
  const by = await progressByCourse(user.id, courses.map((c) => c.id));
  return courses.map((c) => { const p = by.get(c.id) ?? { total: 0, done: 0 }; return { id: c.id, title: c.title, description: c.description, level: c.level, language: c.language, coverPath: c.coverPath, status: c.status, lessons: p.total, done: p.done, percent: percentOf(p.done, p.total) }; }).filter((c) => c.lessons > 0);
}

export async function studentCourse(user: CurrentUser, courseId: string) {
  const course = await db.course.findFirst({ where: { id: courseId, ...(await courseWhere(user)) } });
  if (!course) return null;
  const units = await db.courseUnit.findMany({ where: { courseId }, orderBy: { order: "asc" }, include: { lessons: { where: user.role === "STUDENT" ? { status: "PUBLISHED" } : {}, orderBy: { order: "asc" }, select: { id: true, title: true, order: true, estimatedMinutes: true, status: true } } } });
  const lessonIds = units.flatMap((u) => u.lessons.map((l) => l.id));
  const prog = await db.lessonProgress.findMany({ where: { studentId: user.id, lessonId: { in: lessonIds } } });
  const done = new Set(prog.filter((p) => p.completedAt).map((p) => p.lessonId));
  const visibleUnits = units.filter((u) => u.lessons.length > 0 || user.role !== "STUDENT");
  const total = lessonIds.filter(() => true).length;
  const doneN = lessonIds.filter((i) => done.has(i)).length;
  // first lesson the student has not finished (where "Continue" goes)
  const next = visibleUnits.flatMap((u) => u.lessons).find((l) => !done.has(l.id)) ?? null;
  return { course, units: visibleUnits.map((u) => ({ id: u.id, title: u.title, lessons: u.lessons.map((l) => ({ ...l, done: done.has(l.id) })) })), total, done: doneN, percent: percentOf(doneN, total), nextLessonId: next?.id ?? null };
}

/** The lesson page: content, vocabulary, previous / next and the files the student may open. Also records "opened" for students. */
export async function studentLesson(user: CurrentUser, lessonId: string, now: Date) {
  const lesson = await accessibleLesson(user, lessonId);
  if (!lesson) return null;
  const siblings = await db.lesson.findMany({ where: { unit: { courseId: lesson.unit.courseId }, ...(user.role === "STUDENT" ? { status: "PUBLISHED" } : {}) }, orderBy: [{ unit: { order: "asc" } }, { order: "asc" }], select: { id: true, title: true } });
  const idx = siblings.findIndex((s) => s.id === lesson.id);
  const blocks = parseBlocks(lesson.blocks);
  const refs = [...new Set(blocks.blocks.flatMap((b) => (b.type === "audio" ? [b.materialId] : b.type === "attachments" ? b.materialIds : [])))];
  const mats = refs.length ? await db.material.findMany({ where: { id: { in: refs }, status: { not: "ARCHIVED" } }, select: { id: true, title: true, type: true, sizeBytes: true, allowDownload: true, category: true } }) : [];
  let progress = null as null | { completed: boolean; seconds: number };
  if (user.role === "STUDENT") {
    const p = await db.lessonProgress.upsert({ where: { studentId_lessonId: { studentId: user.id, lessonId } }, create: { studentId: user.id, lessonId, lastOpenedAt: now }, update: { lastOpenedAt: now } });
    progress = { completed: !!p.completedAt, seconds: p.secondsSpent };
  }
  return { lesson, blocks, materials: Object.fromEntries(mats.map((m) => [m.id, m])), prev: siblings[idx - 1] ?? null, next: siblings[idx + 1] ?? null, position: idx + 1, count: siblings.length, progress };
}

export async function markComplete(studentId: string, lessonId: string, now: Date) {
  await db.lessonProgress.upsert({ where: { studentId_lessonId: { studentId, lessonId } }, create: { studentId, lessonId, completedAt: now, lastOpenedAt: now }, update: { completedAt: now } });
  const lesson = await db.lesson.findUnique({ where: { id: lessonId }, select: { unit: { select: { courseId: true } } } });
  const p = (await progressByCourse(studentId, [lesson!.unit.courseId])).get(lesson!.unit.courseId) ?? { total: 0, done: 0 };
  return { done: p.done, total: p.total, percent: percentOf(p.done, p.total) };
}

/** "Continue learning": the last opened unfinished lesson of a visible course, with its course progress. */
export async function continueLearning(user: CurrentUser) {
  const last = await db.lessonProgress.findFirst({
    where: { studentId: user.id, completedAt: null, lesson: { status: "PUBLISHED", unit: { course: await courseWhere(user) } } },
    orderBy: { lastOpenedAt: "desc" }, include: { lesson: { select: { id: true, title: true, estimatedMinutes: true, unit: { select: { course: { select: { id: true, title: true } } } } } } },
  });
  if (!last) return null;
  const c = last.lesson.unit.course;
  const p = (await progressByCourse(user.id, [c.id])).get(c.id) ?? { total: 0, done: 0 };
  return { lessonId: last.lesson.id, lessonTitle: last.lesson.title, minutes: last.lesson.estimatedMinutes, courseId: c.id, courseTitle: c.title, percent: percentOf(p.done, p.total) };
}

export async function studentProgress(user: CurrentUser, now: Date) {
  const today = localDateKey(now);
  const [courses, acts, counted, completed] = await Promise.all([
    studentCourses(user), db.studyActivity.findMany({ where: { userId: user.id, date: { gte: addDays(today, -6) } } }),
    countedDays(user.id, today), db.lessonProgress.count({ where: { studentId: user.id, completedAt: { not: null }, lesson: { status: "PUBLISHED" } } }),
  ]);
  const byDay = new Map(acts.map((a) => [a.date, a.seconds]));
  const week = Array.from({ length: 7 }, (_, i) => { const date = addDays(today, i - 6); return { date, minutes: Math.round((byDay.get(date) ?? 0) / 60) }; });
  return { courses, lessonsCompleted: completed, coursesCompleted: courses.filter((c) => c.percent === 100).length, week, streak: computeStreak(counted, today), secondsToday: byDay.get(today) ?? 0 };
}

// ---------------------------------------------------------------- library
export interface LibraryFilters { q?: string; category?: string; skill?: string; level?: string; language?: string; type?: string; status?: string; groupId?: string; sort?: string; page?: number }
export const LIBRARY_PAGE = 24;
const MATERIAL_CARD = { id: true, title: true, description: true, type: true, category: true, skill: true, level: true, language: true, sizeBytes: true, coverPath: true, allowDownload: true, status: true, visibility: true, viewCount: true, downloadCount: true, createdAt: true, createdById: true } as const;

export async function libraryList(user: CurrentUser, f: LibraryFilters) {
  const and: Prisma.MaterialWhereInput[] = [await materialWhere(user)];
  if (f.q?.trim()) and.push({ searchText: { contains: searchTextOf(f.q) } });
  for (const k of ["category", "skill", "level", "language", "type"] as const) if (f[k]) and.push({ [k]: f[k] });
  if (user.role !== "STUDENT") {
    // staff: hide material that exists only as a lesson audio (visibility GROUPS and no groups) unless filtering explicitly
    if (f.status) and.push({ status: f.status });
    if (f.groupId) and.push({ groups: { some: { groupId: f.groupId } } });
  }
  const where: Prisma.MaterialWhereInput = { AND: and };
  const page = Math.max(1, f.page ?? 1);
  const [rows, total] = await Promise.all([
    db.material.findMany({ where, orderBy: f.sort === "views" ? [{ viewCount: "desc" }, { createdAt: "desc" }] : { createdAt: "desc" }, skip: (page - 1) * LIBRARY_PAGE, take: LIBRARY_PAGE, select: { ...MATERIAL_CARD, groups: { select: { group: { select: { id: true, name: true } } } } } }),
    db.material.count({ where }),
  ]);
  return { rows: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), groups: r.groups.map((g) => g.group) })), total, page, pages: Math.max(1, Math.ceil(total / LIBRARY_PAGE)) };
}

/** One material for its page. A student's view counts once per day (unique row); staff views are not counted. */
export async function materialPage(user: CurrentUser, m: { id: string }, now: Date) {
  if (user.role === "STUDENT") {
    try {
      await db.$transaction([db.materialView.create({ data: { materialId: m.id, userId: user.id, date: localDateKey(now) } }), db.material.update({ where: { id: m.id }, data: { viewCount: { increment: 1 } } })]);
    } catch { /* already counted today */ }
  }
  return db.material.findUnique({ where: { id: m.id }, include: { groups: { select: { group: { select: { id: true, name: true } } } }, createdBy: { select: { fullName: true } } } });
}

// ---------------------------------------------------------------- staff overviews
/** Students that should see a course: its assigned groups' ACTIVE members (visibility GROUPS) or all active students (ALL). */
async function audience(c: { id: string; visibility: string }): Promise<string[]> {
  if (c.visibility === "ALL") return (await db.user.findMany({ where: { role: "STUDENT", status: "ACTIVE" }, select: { id: true } })).map((u) => u.id);
  return [...new Set((await db.enrollment.findMany({ where: { status: "ACTIVE", group: { courseGroups: { some: { courseId: c.id } } } }, select: { studentId: true } })).map((e) => e.studentId))];
}

export async function staffCourses(user: CurrentUser) {
  const courses = await db.course.findMany({
    where: user.role === "ADMIN" ? {} : { OR: [{ createdById: user.id }, { status: "PUBLISHED" }] }, orderBy: { updatedAt: "desc" },
    include: { groups: { select: { group: { select: { id: true, name: true } } } }, units: { select: { lessons: { select: { id: true, status: true } } } }, createdBy: { select: { fullName: true } } },
  });
  const out = [];
  for (const c of courses) {
    const lessons = c.units.flatMap((u) => u.lessons);
    const published = lessons.filter((l) => l.status === "PUBLISHED").map((l) => l.id);
    const students = c.status === "PUBLISHED" ? await audience(c) : [];
    const done = published.length && students.length ? await db.lessonProgress.count({ where: { lessonId: { in: published }, studentId: { in: students }, completedAt: { not: null } } }) : 0;
    out.push({ id: c.id, title: c.title, level: c.level, language: c.language, status: c.status, visibility: c.visibility, coverPath: c.coverPath, createdById: c.createdById, createdBy: c.createdBy.fullName, groups: c.groups.map((g) => g.group), lessons: lessons.length, published: published.length, students: students.length, percent: percentOf(done, published.length * students.length), updatedAt: c.updatedAt.toISOString() });
  }
  return out;
}

export async function courseBuilder(courseId: string) {
  return db.course.findUnique({ where: { id: courseId }, include: { groups: { select: { groupId: true } }, units: { orderBy: { order: "asc" }, include: { lessons: { orderBy: { order: "asc" }, select: { id: true, title: true, order: true, status: true, estimatedMinutes: true } } } } } });
}
export async function lessonForEditor(lessonId: string) {
  const l = await db.lesson.findUnique({ where: { id: lessonId }, include: { unit: { include: { course: { select: { id: true, title: true, createdById: true } } } }, vocabulary: { orderBy: { order: "asc" } } } });
  return l;
}

/** Group → Learning tab: assigned courses and a students x units progress table. */
export async function groupLearning(groupId: string) {
  const courses = await db.course.findMany({ where: { status: "PUBLISHED", OR: [{ visibility: "ALL" }, { groups: { some: { groupId } } }] }, include: { units: { orderBy: { order: "asc" }, include: { lessons: { where: { status: "PUBLISHED" }, select: { id: true } } } } } });
  const members = await db.enrollment.findMany({ where: { groupId, status: "ACTIVE" }, orderBy: { student: { fullName: "asc" } }, select: { student: { select: { id: true, fullName: true } } } });
  const studentIds = members.map((m) => m.student.id);
  const allLessons = courses.flatMap((c) => c.units.flatMap((u) => u.lessons.map((l) => l.id)));
  const prog = allLessons.length && studentIds.length ? await db.lessonProgress.findMany({ where: { studentId: { in: studentIds }, lessonId: { in: allLessons } }, select: { studentId: true, lessonId: true, completedAt: true, lastOpenedAt: true } }) : [];
  return {
    courses: courses.map((c) => ({
      id: c.id, title: c.title, level: c.level, visibility: c.visibility,
      units: c.units.filter((u) => u.lessons.length).map((u) => ({ id: u.id, title: u.title, lessons: u.lessons.map((l) => l.id) })),
      students: members.map((m) => {
        const mine = prog.filter((p) => p.studentId === m.student.id);
        const done = new Set(mine.filter((p) => p.completedAt).map((p) => p.lessonId));
        const total = c.units.reduce((x, u) => x + u.lessons.length, 0);
        const doneN = c.units.reduce((x, u) => x + u.lessons.filter((l) => done.has(l.id)).length, 0);
        const lessonIds = new Set(c.units.flatMap((u) => u.lessons.map((l) => l.id)));
        const last = mine.filter((p) => lessonIds.has(p.lessonId)).map((p) => p.lastOpenedAt.getTime()).sort((a, b) => b - a)[0];
        return { studentId: m.student.id, name: m.student.fullName, percent: percentOf(doneN, total), units: c.units.filter((u) => u.lessons.length).map((u) => percentOf(u.lessons.filter((l) => done.has(l.id)).length, u.lessons.length)), lastActive: last ? new Date(last).toISOString() : null };
      }),
    })),
  };
}

/** Teacher dashboard: completion of the courses assigned to the teacher's groups. */
export async function teacherLearning(teacherId: string) {
  const groups = await db.group.findMany({ where: { teacherId, status: "ACTIVE" }, select: { id: true, name: true } });
  const out = [];
  for (const g of groups) {
    const d = await groupLearning(g.id);
    const rows = d.courses.flatMap((c) => c.students.map((s) => s.percent));
    out.push({ id: g.id, name: g.name, courses: d.courses.length, students: d.courses[0]?.students.length ?? 0, percent: rows.length ? Math.round(rows.reduce((a, b) => a + b, 0) / rows.length) : null });
  }
  return out;
}
