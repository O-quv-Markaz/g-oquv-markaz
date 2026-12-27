import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { audit } from "./audit";
import { db } from "./db";
import { getNow } from "./now";
import { getNotifySettings } from "./notify-settings";
import { can } from "./permissions";
import { normalizeUzPhone } from "./phone";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { generateTempPassword } from "./temp-password";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export const RELATIONS = ["FATHER", "MOTHER", "GUARDIAN"] as const;
export type Relation = (typeof RELATIONS)[number];
export type ParentErr = { ok: false; code: "forbidden" | "invalid" | "notFound" | "notParent" | "inactive" | "already" | "tooMany" };
const MAX_PARENTS_PER_CHILD = 4;
const MAX_CHILDREN_PER_PARENT = 12;
const fail = (code: ParentErr["code"]): ParentErr => ({ ok: false, code });

// ================================================================ the parent's side: which children, and only those
/** Ids of the children this parent may read RIGHT NOW (ACTIVE link, active student). The only source for every parent-facing permission check. */
export async function activeChildIds(parentId: string): Promise<string[]> {
  const rows = await db.parentStudent.findMany({ where: { parentId, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, select: { studentId: true } });
  return rows.map((r) => r.studentId);
}

/** One child for a parent: null (the caller answers 404) for anybody who is not an ACTIVE link of this parent. */
export async function childFor(user: U, childId: string) {
  if (user.role !== "PARENT") return null;
  const linkedChildIds = await activeChildIds(user.id);
  if (!can(user, "child:read", { id: childId, linkedChildIds })) return null;
  return db.user.findFirst({ where: { id: childId, role: "STUDENT", status: "ACTIVE" }, select: { id: true, fullName: true, avatarUrl: true, dateOfBirth: true } });
}

export interface ChildCard { id: string; fullName: string; avatarUrl: string | null; relation: string; groups: { id: string; name: string; level: string | null; teacher: string | null }[] }
/** The parent's children with their active groups (for the switcher and the home list). */
export async function childrenOf(user: U): Promise<ChildCard[]> {
  if (user.role !== "PARENT") return [];
  const links = await db.parentStudent.findMany({
    where: { parentId: user.id, status: "ACTIVE", student: { role: "STUDENT", status: "ACTIVE" } }, orderBy: { linkedAt: "asc" },
    select: { relation: true, student: { select: { id: true, fullName: true, avatarUrl: true, enrollments: { where: { status: "ACTIVE", group: { status: { not: "ARCHIVED" } } }, select: { group: { select: { id: true, name: true, level: true, teacher: { select: { fullName: true } } } } } } } } },
  });
  return links.map((l) => ({ id: l.student.id, fullName: l.student.fullName, avatarUrl: l.student.avatarUrl, relation: l.relation, groups: l.student.enrollments.map((e) => ({ id: e.group.id, name: e.group.name, level: e.group.level, teacher: e.group.teacher?.fullName ?? null })) }));
}

// ================================================================ staff side: who are this student's parents
export interface ParentRow {
  linkId: string; parentId: string; fullName: string; phone: string; relation: string; status: string; linkedAt: string; linkedBy: string | null;
  disconnectedAt: string | null; disconnectedBy: string | null; children: number; lastLoginAt: string | null; telegram: boolean; mustChangePassword: boolean;
}
/**
 * The parents of a student. Admin: every link including disconnected ones (the history). Teacher: ACTIVE parents of students of their OWN groups,
 * only while the setting allows it (default yes). Students and everybody else: nothing (null).
 */
export async function parentsOfStudent(user: U, studentId: string): Promise<ParentRow[] | null> {
  let activeOnly = false;
  if (user.role !== "ADMIN") {
    if (user.role !== "TEACHER") return null;
    const enr = await db.enrollment.findMany({ where: { studentId }, select: { group: { select: { teacherId: true } } } });
    const groupTeacherIds = enr.map((e) => e.group.teacherId).filter((x): x is string => !!x);
    const teacherSeesParents = (await getNotifySettings()).teacherSeesParentPhone;
    if (!can(user, "parent:list", { groupTeacherIds, teacherSeesParents })) return null;
    activeOnly = true;
  } else if (!can(user, "parent:manage")) return null;
  const rows = await db.parentStudent.findMany({
    where: { studentId, ...(activeOnly ? { status: "ACTIVE", parent: { status: "ACTIVE" } } : {}) }, orderBy: [{ status: "asc" }, { linkedAt: "asc" }],
    include: { parent: { select: { id: true, fullName: true, phone: true, lastLoginAt: true, telegramChatId: true, mustChangePassword: true, _count: { select: { childLinks: { where: { status: "ACTIVE" } } } } } }, linkedBy: { select: { fullName: true } }, disconnectedBy: { select: { fullName: true } } },
  });
  return rows.map((r) => ({
    linkId: r.id, parentId: r.parentId, fullName: r.parent.fullName, phone: r.parent.phone, relation: r.relation, status: r.status, linkedAt: r.linkedAt.toISOString(), linkedBy: r.linkedBy?.fullName ?? null,
    disconnectedAt: r.disconnectedAt?.toISOString() ?? null, disconnectedBy: r.disconnectedBy?.fullName ?? null, children: r.parent._count.childLinks, lastLoginAt: r.parent.lastLoginAt?.toISOString() ?? null,
    telegram: !!r.parent.telegramChatId, mustChangePassword: r.parent.mustChangePassword,
  }));
}

// ================================================================ admin: connect, disconnect, reconnect
export const addParentSchema = z.object({ fullName: z.string().trim().min(2).max(80), phone: z.string().max(30), relation: z.enum(RELATIONS) });
export type AddParentResult = { ok: true; parentId: string; linkId: string; created: boolean; reconnected: boolean; tempPassword?: string } | ParentErr;

/**
 * Connects a parent to a child (admin only; a parent can never choose a child themselves).
 *  - the phone is new: a PARENT account is created with a one-time temporary password (must be changed at the first login);
 *  - the phone already belongs to a PARENT: the child is connected to THAT account (no second account); the name is not changed;
 *  - the phone belongs to anybody else (student, teacher, admin): refused.
 * An earlier DISCONNECTED link of the same pair is reactivated. A student without a guardianPhone gets this number, so the existing Telegram messages
 * to the guardian keep working; an existing guardianPhone is never overwritten.
 */
export async function addParent(user: U, studentId: string, input: unknown, opts: { cost?: number } = {}): Promise<AddParentResult> {
  if (!can(user, "parent:manage")) return fail("forbidden");
  const p = addParentSchema.safeParse(input);
  if (!p.success) return fail("invalid");
  const phone = normalizeUzPhone(p.data.phone);
  if (!phone) return fail("invalid");
  const student = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, guardianPhone: true } });
  if (!student) return fail("notFound");
  const existing = await db.user.findUnique({ where: { phone }, select: { id: true, role: true, status: true } });
  if (existing && existing.role !== "PARENT") return fail("notParent");
  if (existing && existing.status !== "ACTIVE") return fail("inactive");

  const active = await db.parentStudent.count({ where: { studentId, status: "ACTIVE" } });
  const link = existing ? await db.parentStudent.findUnique({ where: { parentId_studentId: { parentId: existing.id, studentId } } }) : null;
  if (link?.status === "ACTIVE") return fail("already");
  if (active >= MAX_PARENTS_PER_CHILD) return fail("tooMany");
  if (existing && (await db.parentStudent.count({ where: { parentId: existing.id, status: "ACTIVE" } })) >= MAX_CHILDREN_PER_PARENT) return fail("tooMany");

  const now = getNow();
  let parentId = existing?.id ?? "", tempPassword: string | undefined;
  if (!existing) {
    tempPassword = generateTempPassword();
    const row = await db.user.create({
      data: { role: "PARENT", fullName: p.data.fullName, nameSearch: normalizeSearch(p.data.fullName), phone, passwordHash: await bcrypt.hash(tempPassword, opts.cost ?? 12), mustChangePassword: true, onboardingCompletedAt: now },
      select: { id: true },
    });
    parentId = row.id;
    await audit({ actorId: user.id, action: "parent.create", entityType: "User", entityId: parentId, metadata: { via: "student", studentId } });
  }
  const saved = link
    ? await db.parentStudent.update({ where: { id: link.id }, data: { status: "ACTIVE", relation: p.data.relation, linkedById: user.id, linkedAt: now, disconnectedAt: null, disconnectedById: null } })
    : await db.parentStudent.create({ data: { parentId, studentId, relation: p.data.relation, linkedById: user.id, linkedAt: now } });
  await audit({ actorId: user.id, action: "parent.link", entityType: "User", entityId: studentId, metadata: { parentId, relation: p.data.relation, reconnected: !!link, newAccount: !existing } });
  if (!student.guardianPhone) {
    await db.user.update({ where: { id: studentId }, data: { guardianPhone: phone } });
    await audit({ actorId: user.id, action: "student.guardianPhone.set", entityType: "User", entityId: studentId, metadata: { from: "parent" } });
  }
  return { ok: true, parentId, linkId: saved.id, created: !existing, reconnected: !!link, tempPassword };
}

/** Ends a link: the parent stops seeing that child at once; the row (who, when) stays as history. */
export async function disconnectParent(user: U, linkId: string): Promise<{ ok: true } | ParentErr> {
  if (!can(user, "parent:manage")) return fail("forbidden");
  const link = await db.parentStudent.findUnique({ where: { id: linkId }, select: { id: true, parentId: true, studentId: true, status: true } });
  if (!link) return fail("notFound");
  if (link.status !== "ACTIVE") return { ok: true };
  await db.parentStudent.update({ where: { id: link.id }, data: { status: "DISCONNECTED", disconnectedAt: getNow(), disconnectedById: user.id } });
  await audit({ actorId: user.id, action: "parent.unlink", entityType: "User", entityId: link.studentId, metadata: { parentId: link.parentId } });
  return { ok: true };
}
export async function reconnectParent(user: U, linkId: string): Promise<{ ok: true } | ParentErr> {
  if (!can(user, "parent:manage")) return fail("forbidden");
  const link = await db.parentStudent.findUnique({ where: { id: linkId }, select: { id: true, parentId: true, studentId: true, status: true, parent: { select: { status: true } } } });
  if (!link) return fail("notFound");
  if (link.status === "ACTIVE") return { ok: true };
  if (link.parent.status !== "ACTIVE") return fail("inactive");
  if ((await db.parentStudent.count({ where: { studentId: link.studentId, status: "ACTIVE" } })) >= MAX_PARENTS_PER_CHILD) return fail("tooMany");
  await db.parentStudent.update({ where: { id: link.id }, data: { status: "ACTIVE", linkedById: user.id, linkedAt: getNow(), disconnectedAt: null, disconnectedById: null } });
  await audit({ actorId: user.id, action: "parent.link", entityType: "User", entityId: link.studentId, metadata: { parentId: link.parentId, reconnected: true } });
  return { ok: true };
}

/** A new one-time password for a parent who is locked out (admin only); older sessions stop working and the next login must change it. */
export async function resetParentPassword(user: U, parentId: string): Promise<{ ok: true; tempPassword: string } | ParentErr> {
  if (!can(user, "parent:manage")) return fail("forbidden");
  const t = await db.user.findFirst({ where: { id: parentId, role: "PARENT" }, select: { id: true } });
  if (!t) return fail("notFound");
  const tempPassword = generateTempPassword();
  await db.user.update({ where: { id: parentId }, data: { passwordHash: await bcrypt.hash(tempPassword, 12), mustChangePassword: true, passwordChangedAt: getNow() } });
  await audit({ actorId: user.id, action: "user.password.reset", entityType: "User", entityId: parentId, metadata: { via: "admin", role: "PARENT" } });
  return { ok: true, tempPassword };
}
