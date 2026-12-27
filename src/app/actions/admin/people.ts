"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { adminActor, fail } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { checkEnroll } from "@/lib/capacity";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { normalizeSearch } from "@/lib/search";
import { generateTempPassword } from "@/lib/temp-password";
import { fieldErrors } from "@/lib/validation";
import { studentSchema, teacherSchema } from "@/lib/validation-admin";

type Errors = Record<string, string>;
export type PersonResult =
  | { ok: true; id: string; tempPassword?: string }
  | { ok: false; errors: Errors; needsConfirm?: boolean; overBy?: number };

const refresh = () => revalidatePath("/", "layout");

async function taken(phone: string, email: string | null, exceptId?: string): Promise<Errors | null> {
  const [p, e] = await Promise.all([
    db.user.findFirst({ where: { phone, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }),
    email ? db.user.findFirst({ where: { email, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { id: true } }) : null,
  ]);
  const errors: Errors = {};
  if (p) errors.phone = "phoneTaken";
  if (e) errors.email = "emailTaken";
  return Object.keys(errors).length ? errors : null;
}

/* ------------------------------ teachers (admin only) ------------------------------ */

export async function createTeacherAction(input: unknown): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "teacher:create")) return fail("forbidden");
  const parsed = teacherSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const clash = await taken(d.phone, d.email);
  if (clash) return { ok: false, errors: clash };

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);
  const created = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        role: "TEACHER", fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), phone: d.phone, email: d.email, bio: d.bio,
        passwordHash, mustChangePassword: true, onboardingCompletedAt: new Date(),
      },
    });
    await audit({ actorId: actor.id, action: "teacher.create", entityType: "User", entityId: u.id, metadata: { fullName: d.fullName } }, tx);
    return u;
  });
  refresh();
  return { ok: true, id: created.id, tempPassword }; // shown once, never stored
}

export async function updateTeacherAction(id: string, input: unknown): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "teacher:update", { id })) return fail("forbidden");
  const target = await db.user.findFirst({ where: { id, role: "TEACHER" }, select: { id: true } });
  if (!target) return fail("notFound");
  const parsed = teacherSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const clash = await taken(d.phone, d.email, id);
  if (clash) return { ok: false, errors: clash };
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), phone: d.phone, email: d.email, bio: d.bio } });
    await audit({ actorId: actor.id, action: "teacher.update", entityType: "User", entityId: id }, tx);
  });
  refresh();
  return { ok: true, id };
}

export async function setTeacherStatusAction(id: string, status: "ACTIVE" | "INACTIVE" | "ARCHIVED"): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "teacher:setStatus", { id })) return fail("forbidden");
  if (!["ACTIVE", "INACTIVE", "ARCHIVED"].includes(status)) return fail("invalid");
  const target = await db.user.findFirst({ where: { id, role: "TEACHER" }, select: { id: true } });
  if (!target) return fail("notFound");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { status } });
    await audit({ actorId: actor.id, action: "teacher.status", entityType: "User", entityId: id, metadata: { status } }, tx);
  });
  refresh();
  return { ok: true, id };
}

export async function resetTeacherPasswordAction(id: string): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "teacher:resetPassword", { id })) return fail("forbidden");
  const target = await db.user.findFirst({ where: { id, role: "TEACHER" }, select: { id: true } });
  if (!target) return fail("notFound");
  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date() } });
    await audit({ actorId: actor.id, action: "password.reset", entityType: "User", entityId: id }, tx);
  });
  return { ok: true, id, tempPassword };
}

/* ------------------------------ students (admin only for writes) ------------------------------ */

export async function createStudentAction(input: unknown, allowOverCapacity = false): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "student:create")) return fail("forbidden");
  const parsed = studentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const clash = await taken(d.phone, d.email);
  if (clash) return { ok: false, errors: clash };

  let group: { id: string; capacity: number; status: string; active: number } | null = null;
  if (d.groupId) {
    const g = await db.group.findUnique({ where: { id: d.groupId }, select: { id: true, capacity: true, status: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } });
    if (!g || g.status === "ARCHIVED") return { ok: false, errors: { groupId: "groupUnavailable" } };
    group = { id: g.id, capacity: g.capacity, status: g.status, active: g._count.enrollments };
    const cap = checkEnroll(group.active, group.capacity, 1, allowOverCapacity);
    if (!cap.ok) return { ok: false, errors: { form: "overCapacity" }, needsConfirm: true, overBy: cap.overBy };
  }

  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);
  const created = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: {
        role: "STUDENT", fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), phone: d.phone, email: d.email,
        dateOfBirth: new Date(d.dateOfBirth), guardianPhone: d.guardianPhone, passwordHash, mustChangePassword: true,
      },
    });
    await audit({ actorId: actor.id, action: "student.create", entityType: "User", entityId: u.id, metadata: { manual: true } }, tx);
    if (group) {
      const e = await tx.enrollment.create({ data: { studentId: u.id, groupId: group.id } });
      await audit({ actorId: actor.id, action: "enrollment.create", entityType: "Enrollment", entityId: e.id, metadata: { groupId: group.id, studentId: u.id } }, tx);
    }
    return u;
  });
  refresh();
  return { ok: true, id: created.id, tempPassword };
}

export async function updateStudentAction(id: string, input: unknown): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "student:update", { id })) return fail("forbidden");
  const target = await db.user.findFirst({ where: { id, role: "STUDENT" }, select: { id: true } });
  if (!target) return fail("notFound");
  const parsed = studentSchema.omit({ groupId: true }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  const clash = await taken(d.phone, d.email, id);
  if (clash) return { ok: false, errors: clash };
  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id },
      data: { fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), phone: d.phone, email: d.email, dateOfBirth: new Date(d.dateOfBirth), guardianPhone: d.guardianPhone },
    });
    await audit({ actorId: actor.id, action: "student.update", entityType: "User", entityId: id }, tx);
  });
  refresh();
  return { ok: true, id };
}

/** Students are never hard-deleted: deactivate (cannot log in) or archive (also leaves all groups). */
export async function setStudentStatusAction(id: string, status: "ACTIVE" | "INACTIVE" | "ARCHIVED"): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "student:setStatus", { id })) return fail("forbidden");
  if (!["ACTIVE", "INACTIVE", "ARCHIVED"].includes(status)) return fail("invalid");
  const target = await db.user.findFirst({ where: { id, role: "STUDENT" }, select: { id: true } });
  if (!target) return fail("notFound");
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { status } });
    let left = 0;
    if (status === "ARCHIVED") {
      const r = await tx.enrollment.updateMany({ where: { studentId: id, status: "ACTIVE" }, data: { status: "LEFT", leftAt: new Date(), note: "archived" } });
      left = r.count;
    }
    await audit({ actorId: actor.id, action: status === "ARCHIVED" ? "student.archive" : "student.status", entityType: "User", entityId: id, metadata: { status, enrollmentsClosed: left } }, tx);
  });
  refresh();
  return { ok: true, id };
}

export async function resetStudentPasswordAction(id: string): Promise<PersonResult> {
  const actor = await adminActor();
  if (!actor || !can(actor, "student:resetPassword", { id })) return fail("forbidden");
  const target = await db.user.findFirst({ where: { id, role: "STUDENT" }, select: { id: true } });
  if (!target) return fail("notFound");
  const tempPassword = generateTempPassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, passwordChangedAt: new Date() } });
    await audit({ actorId: actor.id, action: "password.reset", entityType: "User", entityId: id }, tx);
  });
  return { ok: true, id, tempPassword };
}
