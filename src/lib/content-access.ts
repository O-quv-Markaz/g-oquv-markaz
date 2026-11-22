import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { can } from "./permissions";
import type { CurrentUser } from "./session";

/**
 * Who may see which course / material. One place, used by every loader, action and file route.
 *  admin    everything.
 *  teacher  their own content in any status, plus PUBLISHED content of others (to attach it).
 *  student  PUBLISHED content that is visible to ALL, or assigned to one of their ACTIVE groups. A group they left gives nothing.
 * Payment status is never consulted.
 */
export async function activeGroupIds(studentId: string): Promise<string[]> {
  return (await db.enrollment.findMany({ where: { studentId, status: "ACTIVE", group: { status: { not: "ARCHIVED" } } }, select: { groupId: true } })).map((e) => e.groupId);
}

const studentVisible = (ids: string[]) => ({ status: "PUBLISHED", OR: [{ visibility: "ALL" }, { visibility: "GROUPS", groups: { some: { groupId: { in: ids } } } }] });

export async function materialWhere(user: Pick<CurrentUser, "id" | "role">): Promise<Prisma.MaterialWhereInput> {
  if (user.role === "ADMIN") return {};
  if (user.role === "TEACHER") return { OR: [{ createdById: user.id }, { status: "PUBLISHED" }] };
  return studentVisible(await activeGroupIds(user.id)) as Prisma.MaterialWhereInput;
}

export async function courseWhere(user: Pick<CurrentUser, "id" | "role">): Promise<Prisma.CourseWhereInput> {
  if (user.role === "ADMIN") return {};
  if (user.role === "TEACHER") return { OR: [{ createdById: user.id }, { status: "PUBLISHED" }] };
  const ids = await activeGroupIds(user.id);
  return { status: "PUBLISHED", OR: [{ visibility: "ALL" }, { visibility: "GROUPS", groups: { some: { groupId: { in: ids } } } }] };
}

/** A material the user may open (null = no access, and no hint whether it exists). Students also get files linked from lessons they may see. */
export async function accessibleMaterial(user: CurrentUser, id: string) {
  const m = await db.material.findFirst({ where: { id, ...(await materialWhere(user)) } });
  if (m) return can(user, "content:view", user.role === "STUDENT" ? { entitled: true, published: m.status === "PUBLISHED" } : { createdById: m.createdById, published: m.status === "PUBLISHED" }) ? m : null;
  if (user.role !== "STUDENT") return null;
  const linked = await db.lessonMaterial.findFirst({ where: { materialId: id, material: { status: { not: "ARCHIVED" } }, lesson: { status: "PUBLISHED", unit: { course: await courseWhere(user) } } }, select: { material: true } });
  return linked?.material ?? null;
}

export async function accessibleCourse(user: CurrentUser, id: string) {
  return db.course.findFirst({ where: { id, ...(await courseWhere(user)) } });
}

/** A lesson of a course the student may see, and only when the lesson itself is PUBLISHED (staff see drafts of content they may open). */
export async function accessibleLesson(user: CurrentUser, lessonId: string) {
  const where: Prisma.LessonWhereInput = { id: lessonId, ...(user.role === "STUDENT" ? { status: "PUBLISHED" } : {}), unit: { course: await courseWhere(user) } };
  return db.lesson.findFirst({ where, include: { unit: { include: { course: true } }, vocabulary: { orderBy: { order: "asc" } } } });
}

/** Group ids a teacher may assign content to: only the groups they own (admin: any group). */
export async function assignableGroups(user: Pick<CurrentUser, "id" | "role">) {
  return db.group.findMany({ where: { status: { not: "ARCHIVED" }, ...(user.role === "ADMIN" ? {} : { teacherId: user.id }) }, orderBy: { name: "asc" }, select: { id: true, name: true, level: true, teacherId: true } });
}
