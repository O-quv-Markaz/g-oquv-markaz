import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";

export const PAGE_SIZE = 25;
const ACTIVE = "ACTIVE";

/* ---------------- teachers (admin) ---------------- */

export async function listTeachers(params: { q?: string; status?: string }) {
  const where: Prisma.UserWhereInput = { role: "TEACHER" };
  if (params.status && ["ACTIVE", "INACTIVE", "ARCHIVED"].includes(params.status)) where.status = params.status;
  else where.status = { not: "ARCHIVED" };
  if (params.q) {
    const nq = normalizeSearch(params.q);
    const digits = params.q.replace(/\D/g, "");
    where.OR = [{ nameSearch: { contains: nq } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])];
  }
  const teachers = await db.user.findMany({
    where, orderBy: { nameSearch: "asc" },
    select: { id: true, fullName: true, phone: true, email: true, avatarUrl: true, status: true },
  });
  const ids = teachers.map((t) => t.id);
  const enrollments = ids.length
    ? await db.enrollment.findMany({
        where: { status: ACTIVE, group: { teacherId: { in: ids }, status: { not: "ARCHIVED" } } },
        select: { studentId: true, group: { select: { teacherId: true } } },
      })
    : [];
  const groupCounts = ids.length
    ? await db.group.groupBy({ by: ["teacherId"], where: { teacherId: { in: ids }, status: { not: "ARCHIVED" } }, _count: { _all: true } })
    : [];
  return teachers.map((t) => ({
    ...t,
    groups: groupCounts.find((g) => g.teacherId === t.id)?._count._all ?? 0,
    students: new Set(enrollments.filter((e) => e.group.teacherId === t.id).map((e) => e.studentId)).size,
  }));
}

export async function getTeacher(id: string) {
  return db.user.findFirst({
    where: { id, role: "TEACHER" },
    select: { id: true, fullName: true, phone: true, email: true, bio: true, avatarUrl: true, coverUrl: true, status: true, createdAt: true, lastLoginAt: true, mustChangePassword: true },
  });
}

/* ---------------- students ---------------- */

export interface StudentListParams {
  q?: string; status?: string; group?: string; level?: string; nogroup?: string; sort?: string; page?: number;
}

/** The WHERE of the students list. Shared by the screen and the export so both always have the same scope (a teacher: own groups only). */
export function studentListWhere(actor: Pick<CurrentUser, "id" | "role">, p: StudentListParams): Prisma.UserWhereInput {
  const and: Prisma.UserWhereInput[] = [{ role: "STUDENT" }];
  if (p.status && ["ACTIVE", "INACTIVE", "ARCHIVED"].includes(p.status)) and.push({ status: p.status });
  else if (p.status !== "ALL") and.push({ status: { not: "ARCHIVED" } });
  if (p.q) {
    const nq = normalizeSearch(p.q);
    const digits = p.q.replace(/\D/g, "");
    and.push({ OR: [{ nameSearch: { contains: nq } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] });
  }
  if (p.group) and.push({ enrollments: { some: { groupId: p.group, status: ACTIVE } } });
  if (p.level) and.push({ enrollments: { some: { status: ACTIVE, group: { level: p.level } } } });
  if (p.nogroup === "1") and.push({ enrollments: { none: { status: ACTIVE } } });
  // Teachers only ever see students with an active enrollment in one of their own groups.
  if (actor.role === "TEACHER") and.push({ enrollments: { some: { status: ACTIVE, group: { teacherId: actor.id } } } });
  return { AND: and };
}

export async function listStudents(actor: CurrentUser, p: StudentListParams) {
  const where = studentListWhere(actor, p);

  const orderBy: Prisma.UserOrderByWithRelationInput =
    p.sort === "-name" ? { nameSearch: "desc" } : p.sort === "new" ? { createdAt: "desc" } : p.sort === "old" ? { createdAt: "asc" } : { nameSearch: "asc" };
  const page = Math.max(1, p.page ?? 1);

  const [total, rows] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where, orderBy, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: {
        id: true, fullName: true, phone: true, avatarUrl: true, status: true, createdAt: true,
        enrollments: { where: { status: ACTIVE }, select: { group: { select: { id: true, name: true, level: true } } } },
      },
    }),
  ]);
  return {
    total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    rows: rows.map(({ enrollments, ...r }) => ({ ...r, createdAt: r.createdAt.toISOString(), groups: enrollments.map((e) => e.group) })),
  };
}

export async function getStudentDetail(id: string) {
  const student = await db.user.findFirst({
    where: { id, role: "STUDENT" },
    select: {
      id: true, fullName: true, phone: true, email: true, avatarUrl: true, coverUrl: true, bio: true, dateOfBirth: true, gender: true,
      region: true, district: true, address: true, guardianPhone: true, adminNote: true, interests: true, status: true, createdAt: true,
      lastLoginAt: true, points: true, streakDays: true, onboardingCompletedAt: true, mustChangePassword: true,
      enrollments: {
        orderBy: { joinedAt: "desc" },
        select: {
          id: true, status: true, joinedAt: true, leftAt: true, note: true,
          group: { select: { id: true, name: true, level: true, teacherId: true, status: true, teacher: { select: { id: true, fullName: true } } } },
        },
      },
    },
  });
  return student;
}

/* ---------------- groups ---------------- */

const groupSelect = {
  id: true, name: true, level: true, description: true, room: true, capacity: true, monthlyFee: true,
  startDate: true, endDate: true, status: true, teacherId: true,
  checkInOpensMinutesBefore: true, checkInClosesMinutesAfter: true, checkOutOpensMinutesBefore: true, checkOutClosesMinutesAfter: true, checkOutPolicy: true,
  teacher: { select: { id: true, fullName: true, avatarUrl: true } },
  schedule: { select: { id: true, weekday: true, startTime: true, endTime: true }, orderBy: [{ weekday: "asc" as const }, { startTime: "asc" as const }] },
  _count: { select: { enrollments: { where: { status: ACTIVE } } } },
} satisfies Prisma.GroupSelect;

export async function listGroups(actor: CurrentUser, p: { teacher?: string; level?: string; status?: string; q?: string }) {
  const and: Prisma.GroupWhereInput[] = [];
  if (p.status && ["PLANNED", "ACTIVE", "ARCHIVED"].includes(p.status)) and.push({ status: p.status });
  else if (p.status !== "ALL") and.push({ status: { not: "ARCHIVED" } });
  if (p.level) and.push({ level: p.level });
  if (p.q) and.push({ name: { contains: p.q.trim(), mode: "insensitive" } });
  if (actor.role === "TEACHER") and.push({ teacherId: actor.id });
  else if (p.teacher) and.push({ teacherId: p.teacher });
  const groups = await db.group.findMany({ where: { AND: and }, orderBy: [{ status: "asc" }, { name: "asc" }], select: groupSelect });
  return groups.map(serializeGroup);
}

export async function getGroup(id: string) {
  const g = await db.group.findUnique({ where: { id }, select: groupSelect });
  return g ? serializeGroup(g) : null;
}

type GroupRow = Prisma.GroupGetPayload<{ select: typeof groupSelect }>;
export function serializeGroup(g: GroupRow) {
  const { _count, startDate, endDate, ...rest } = g;
  return { ...rest, startDate: startDate.toISOString(), endDate: endDate ? endDate.toISOString() : null, activeCount: _count.enrollments };
}
export type GroupView = ReturnType<typeof serializeGroup>;

export async function groupMembers(groupId: string) {
  const rows = await db.enrollment.findMany({
    where: { groupId, status: ACTIVE }, orderBy: { student: { nameSearch: "asc" } },
    select: { id: true, joinedAt: true, note: true, student: { select: { id: true, fullName: true, phone: true, avatarUrl: true, status: true } } },
  });
  return rows.map((r) => ({ enrollmentId: r.id, joinedAt: r.joinedAt.toISOString(), note: r.note, ...r.student }));
}

/** Teacher/student facts needed by can(): who is enrolled, which teachers a student belongs to. */
export async function groupPermissionFacts(groupId: string) {
  const g = await db.group.findUnique({
    where: { id: groupId },
    select: { teacherId: true, status: true, capacity: true, enrollments: { where: { status: ACTIVE }, select: { studentId: true } } },
  });
  return g && { teacherId: g.teacherId, status: g.status, capacity: g.capacity, memberIds: g.enrollments.map((e) => e.studentId) };
}

export async function studentPermissionFacts(studentId: string) {
  const rows = await db.enrollment.findMany({ where: { studentId }, select: { group: { select: { teacherId: true } } } });
  return { groupTeacherIds: rows.map((r) => r.group.teacherId).filter((x): x is string => !!x) };
}

/** Groups used for schedule views and conflict checks (non-archived), with teacher info. */
export async function scheduleGroups(actor: CurrentUser, filter: { teacher?: string; room?: string } = {}) {
  const and: Prisma.GroupWhereInput[] = [{ status: { not: "ARCHIVED" } }];
  if (actor.role === "TEACHER") and.push({ teacherId: actor.id });
  else if (filter.teacher) and.push({ teacherId: filter.teacher });
  const groups = await db.group.findMany({ where: { AND: and }, select: groupSelect, orderBy: { name: "asc" } });
  const rows = groups.map(serializeGroup);
  return filter.room ? rows.filter((g) => (g.room ?? "").trim().toLowerCase() === filter.room!.trim().toLowerCase()) : rows;
}

export async function studentGroups(studentId: string) {
  const rows = await db.enrollment.findMany({
    where: { studentId, status: ACTIVE, group: { status: { not: "ARCHIVED" } } },
    select: {
      group: {
        select: {
          id: true, name: true, level: true, room: true, status: true, startDate: true, endDate: true, teacherId: true,
          teacher: { select: { id: true, fullName: true, avatarUrl: true, bio: true } },
          schedule: { select: { id: true, weekday: true, startTime: true, endTime: true } },
        },
      },
    },
  });
  return rows.map((r) => ({
    ...r.group, startDate: r.group.startDate.toISOString(), endDate: r.group.endDate ? r.group.endDate.toISOString() : null,
  }));
}

export async function teacherOptions() {
  return db.user.findMany({ where: { role: "TEACHER", status: ACTIVE }, orderBy: { nameSearch: "asc" }, select: { id: true, fullName: true, avatarUrl: true } });
}

/* ---------------- dashboards ---------------- */

export async function adminCounts() {
  const [students, groups, teachers, noGroup] = await Promise.all([
    db.user.count({ where: { role: "STUDENT", status: ACTIVE } }),
    db.group.count({ where: { status: ACTIVE } }),
    db.user.count({ where: { role: "TEACHER", status: ACTIVE } }),
    db.user.count({ where: { role: "STUDENT", status: ACTIVE, enrollments: { none: { status: ACTIVE } } } }),
  ]);
  return { students, groups, teachers, noGroup };
}

export async function teacherCounts(teacherId: string) {
  const [groups, enr] = await Promise.all([
    db.group.count({ where: { teacherId, status: { not: "ARCHIVED" } } }),
    db.enrollment.findMany({ where: { status: ACTIVE, group: { teacherId, status: { not: "ARCHIVED" } } }, select: { studentId: true } }),
  ]);
  return { groups, students: new Set(enr.map((e) => e.studentId)).size };
}

/** Student-facing: own active groups with teacher info, schedule and class size (no classmate details). */
export async function myGroupsView(studentId: string) {
  const groups = await studentGroups(studentId);
  const counts = groups.length
    ? await db.enrollment.groupBy({ by: ["groupId"], where: { groupId: { in: groups.map((g) => g.id) }, status: ACTIVE }, _count: { _all: true } })
    : [];
  return groups.map((g) => ({ ...g, classmates: counts.find((c) => c.groupId === g.id)?._count._all ?? 0 }));
}
