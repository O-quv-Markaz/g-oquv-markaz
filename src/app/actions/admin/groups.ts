"use server";

import { revalidatePath } from "next/cache";
import { fail, maskPhone, staffActor } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { finalizeRecent, resetFinalizeThrottle } from "@/lib/attendance-db";
import { getNow } from "@/lib/now";
import { checkEnroll } from "@/lib/capacity";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { groupPermissionFacts } from "@/lib/queries";
import { dateKeyToUtc, detectConflicts, localDateKey, type ConflictItem } from "@/lib/schedule";
import { fieldErrors } from "@/lib/validation";
import { groupSchema, transferSchema } from "@/lib/validation-admin";

const refresh = () => { resetFinalizeThrottle(); revalidatePath("/", "layout"); };
type Errors = Record<string, string>;

export interface ConflictView {
  type: "teacher" | "room" | "self";
  weekday: number;
  from: string;
  to: string;
  /** name of the other group; null when the actor may not see it (teacher vs. another teacher's group) */
  otherGroup: string | null;
  otherGroupId: string | null;
}

interface SlotInput { weekday: number; startTime: string; endTime: string }

/** Conflicts of a proposed schedule against every other non-archived group. */
async function computeConflicts(
  actor: { id: string; role: string },
  p: { groupId?: string | null; teacherId?: string | null; room?: string | null; schedule: SlotInput[] },
): Promise<ConflictView[]> {
  const others = await db.group.findMany({
    where: {
      status: { not: "ARCHIVED" }, ...(p.groupId ? { id: { not: p.groupId } } : {}),
      OR: [...(p.teacherId ? [{ teacherId: p.teacherId }] : []), ...(p.room ? [{ room: { not: null } }] : [])],
    },
    select: { id: true, name: true, teacherId: true, room: true, schedule: { select: { weekday: true, startTime: true, endTime: true } } },
  });
  const mine = "__mine__";
  const items: ConflictItem[] = [
    ...p.schedule.map((s) => ({ groupId: mine, groupName: "", teacherId: p.teacherId, room: p.room, ...s })),
    ...others.flatMap((g) => g.schedule.map((s) => ({ groupId: g.id, groupName: g.name, teacherId: g.teacherId, room: g.room, ...s }))),
  ];
  return detectConflicts(items)
    .filter((c) => c.a.groupId === mine || c.b.groupId === mine)
    .map((c) => {
      const other = c.a.groupId === mine ? c.b : c.a;
      const visible = actor.role === "ADMIN" || other.groupId === mine || (other.teacherId && other.teacherId === actor.id);
      return {
        type: c.type, weekday: c.weekday, from: c.from, to: c.to,
        otherGroup: other.groupId === mine ? null : visible ? other.groupName ?? null : null,
        otherGroupId: other.groupId === mine || !visible ? null : other.groupId,
      };
    });
}

export async function checkGroupConflictsAction(input: { groupId?: string | null; teacherId?: string | null; room?: string | null; schedule: SlotInput[] }): Promise<ConflictView[]> {
  const actor = await staffActor();
  if (!actor || !can(actor, "group:list")) return [];
  const teacherId = actor.role === "TEACHER" ? actor.id : input.teacherId || null;
  const valid = (input.schedule ?? []).filter((s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(s.startTime) && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.endTime) && s.endTime > s.startTime && Number.isInteger(s.weekday));
  return computeConflicts(actor, { groupId: input.groupId, teacherId, room: input.room?.trim() || null, schedule: valid });
}

export type SaveGroupResult =
  | { ok: true; id: string }
  | { ok: false; errors: Errors; conflicts?: ConflictView[]; canOverride?: boolean };

export async function saveGroupAction(id: string | null, input: unknown, force = false): Promise<SaveGroupResult> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");

  let existing: { teacherId: string | null; status: string } | null = null;
  if (id) {
    const facts = await groupPermissionFacts(id);
    if (!facts) return fail("notFound");
    if (!can(actor, "group:update", { teacherId: facts.teacherId })) return fail("forbidden");
    if (facts.status === "ARCHIVED") return fail("groupArchived");
    existing = facts;
  } else if (!can(actor, "group:create")) return fail("forbidden");

  const parsed = groupSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;

  // Teachers always own the groups they create or edit; admins choose.
  const teacherId = actor.role === "TEACHER" ? actor.id : d.teacherId;
  if (!teacherId) return { ok: false, errors: { teacherId: "teacherRequired" } };
  const teacher = await db.user.findFirst({ where: { id: teacherId, role: "TEACHER", status: "ACTIVE" }, select: { id: true } });
  if (!teacher) return { ok: false, errors: { teacherId: "teacherInvalid" } };

  const conflicts = await computeConflicts(actor, { groupId: id, teacherId, room: d.room, schedule: d.schedule });
  const hard = conflicts.some((c) => c.type === "self");
  const soft = conflicts.filter((c) => c.type !== "self");
  const mayOverride = can(actor, "group:overrideConflicts");
  if (hard || (soft.length && !(mayOverride && force))) {
    return { ok: false, errors: { form: "conflicts" }, conflicts, canOverride: mayOverride && !hard };
  }

  const data = {
    name: d.name, level: d.level, description: d.description, teacherId, room: d.room, capacity: d.capacity, monthlyFee: d.monthlyFee,
    startDate: dateKeyToUtc(d.startDate), endDate: d.endDate ? dateKeyToUtc(d.endDate) : null, status: d.status,
    checkInOpensMinutesBefore: d.checkInOpensMinutesBefore, checkInClosesMinutesAfter: d.checkInClosesMinutesAfter,
    checkOutOpensMinutesBefore: d.checkOutOpensMinutesBefore, checkOutClosesMinutesAfter: d.checkOutClosesMinutesAfter,
    checkOutPolicy: d.checkOutPolicy,
  };
  const saved = await db.$transaction(async (tx) => {
    const g = id
      ? await tx.group.update({ where: { id }, data })
      : await tx.group.create({ data });
    // Keep the id of every unchanged slot: attendance and cancellations refer to it. Only removed slots are deleted.
    const current = await tx.groupSchedule.findMany({ where: { groupId: g.id } });
    const sig = (s: { weekday: number; startTime: string; endTime: string }) => `${s.weekday}|${s.startTime}|${s.endTime}`;
    const wanted = new Map<string, number>();
    for (const s of d.schedule) wanted.set(sig(s), (wanted.get(sig(s)) ?? 0) + 1);
    const kept = new Map<string, number>();
    const drop: string[] = [];
    for (const c of current) {
      const used = kept.get(sig(c)) ?? 0;
      if (used < (wanted.get(sig(c)) ?? 0)) kept.set(sig(c), used + 1); else drop.push(c.id);
    }
    if (drop.length) await tx.groupSchedule.deleteMany({ where: { id: { in: drop } } });
    const toCreate = d.schedule.filter((s) => { const left = (wanted.get(sig(s)) ?? 0) - (kept.get(sig(s)) ?? 0); if (left > 0) { kept.set(sig(s), (kept.get(sig(s)) ?? 0) + 1); return true; } return false; });
    if (toCreate.length) await tx.groupSchedule.createMany({ data: toCreate.map((s) => ({ ...s, groupId: g.id })) });
    await audit({
      actorId: actor.id, action: id ? "group.update" : "group.create", entityType: "Group", entityId: g.id,
      metadata: { name: d.name, teacherId, slots: d.schedule.length, conflictsOverridden: soft.length > 0 },
    }, tx);
    return g;
  });
  refresh();
  void localDateKey;
  return { ok: true, id: saved.id };
}

export async function archiveGroupAction(id: string): Promise<{ ok: boolean; errors?: Errors }> {
  const actor = await staffActor();
  const facts = await groupPermissionFacts(id);
  if (!actor || !facts) return fail("notFound");
  if (!can(actor, "group:archive", { teacherId: facts.teacherId })) return fail("forbidden");
  // lessons whose windows already passed must record their absences before the history is closed
  await finalizeRecent([id], getNow(), 60, false);
  await db.$transaction(async (tx) => {
    const r = await tx.enrollment.updateMany({ where: { groupId: id, status: "ACTIVE" }, data: { status: "LEFT", leftAt: new Date(), note: "group archived" } });
    await tx.group.update({ where: { id }, data: { status: "ARCHIVED" } });
    await audit({ actorId: actor.id, action: "group.archive", entityType: "Group", entityId: id, metadata: { studentsLeft: r.count } }, tx);
  });
  refresh();
  return { ok: true };
}

/** Copies settings and schedule, never students. The copy is PLANNED; saving it re-runs conflict checks. */
export async function duplicateGroupAction(id: string): Promise<{ ok: true; id: string } | { ok: false; errors: Errors }> {
  const actor = await staffActor();
  const facts = await groupPermissionFacts(id);
  if (!actor || !facts) return fail("notFound");
  if (!can(actor, "group:duplicate", { teacherId: facts.teacherId })) return fail("forbidden");
  const src = await db.group.findUnique({ where: { id }, include: { schedule: true } });
  if (!src) return fail("notFound");
  const copy = await db.$transaction(async (tx) => {
    const g = await tx.group.create({
      data: {
        name: `${src.name} (copy)`.slice(0, 60), level: src.level, description: src.description, teacherId: src.teacherId, room: src.room,
        capacity: src.capacity, monthlyFee: src.monthlyFee, startDate: src.startDate, endDate: src.endDate, status: "PLANNED",
        checkInOpensMinutesBefore: src.checkInOpensMinutesBefore, checkInClosesMinutesAfter: src.checkInClosesMinutesAfter,
        checkOutOpensMinutesBefore: src.checkOutOpensMinutesBefore, checkOutClosesMinutesAfter: src.checkOutClosesMinutesAfter,
        schedule: { create: src.schedule.map((s) => ({ weekday: s.weekday, startTime: s.startTime, endTime: s.endTime })) },
      },
    });
    await audit({ actorId: actor.id, action: "group.duplicate", entityType: "Group", entityId: g.id, metadata: { from: id } }, tx);
    return g;
  });
  refresh();
  return { ok: true, id: copy.id };
}

/* ------------------------------ students in groups ------------------------------ */

export interface PickerStudent { id: string; fullName: string; phone: string; avatarUrl: string | null; groups: string[]; hasGroup: boolean }

/** Students that can be added to the group: those without a group first. Teachers get masked phones. */
export async function searchPickerStudentsAction(groupId: string, q: string): Promise<PickerStudent[]> {
  const actor = await staffActor();
  const facts = await groupPermissionFacts(groupId);
  if (!actor || !facts || !can(actor, "group:manageStudents", { teacherId: facts.teacherId })) return [];
  const { normalizeSearch } = await import("@/lib/search");
  const nq = normalizeSearch(q ?? "");
  const digits = (q ?? "").replace(/\D/g, "");
  const base = {
    role: "STUDENT", status: "ACTIVE",
    enrollments: { none: { groupId, status: "ACTIVE" } },
    ...(nq ? { OR: [{ nameSearch: { contains: nq } }, ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [])] } : {}),
  };
  const select = {
    id: true, fullName: true, phone: true, avatarUrl: true,
    enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { name: true, teacherId: true } } } },
  } as const;
  const noGroup = await db.user.findMany({ where: { ...base, AND: [{ enrollments: { none: { status: "ACTIVE" } } }] }, orderBy: { nameSearch: "asc" }, take: 40, select });
  let rest: typeof noGroup = [];
  if (noGroup.length < 40) {
    rest = await db.user.findMany({
      where: {
        ...base,
        // teachers may only pick unassigned students or ones already in their own groups
        AND: [{ enrollments: { some: { status: "ACTIVE", ...(actor.role === "TEACHER" ? { group: { teacherId: actor.id } } : {}) } } }],
      },
      orderBy: { nameSearch: "asc" }, take: 40 - noGroup.length, select,
    });
  }
  return [...noGroup, ...rest].map((s) => ({
    id: s.id, fullName: s.fullName, avatarUrl: s.avatarUrl,
    phone: actor.role === "ADMIN" ? s.phone : maskPhone(s.phone),
    groups: s.enrollments.map((e) => e.group.name), hasGroup: s.enrollments.length > 0,
  }));
}

export async function addStudentsToGroupAction(groupId: string, studentIds: string[], allowOverCapacity = false) {
  const actor = await staffActor();
  const facts = await groupPermissionFacts(groupId);
  if (!actor || !facts) return fail("notFound");
  if (!can(actor, "group:manageStudents", { teacherId: facts.teacherId })) return fail("forbidden");
  if (facts.status === "ARCHIVED") return fail("groupArchived");
  const ids = [...new Set(studentIds)].filter(Boolean).slice(0, 100);
  if (!ids.length) return fail("noStudents");

  const students = await db.user.findMany({
    where: { id: { in: ids }, role: "STUDENT", status: "ACTIVE" },
    select: { id: true, enrollments: { where: { status: "ACTIVE" }, select: { groupId: true, group: { select: { teacherId: true } } } } },
  });
  const addable = students.filter((s) => {
    if (s.enrollments.some((e) => e.groupId === groupId)) return false; // already here
    if (actor.role === "TEACHER" && s.enrollments.some((e) => e.group.teacherId !== actor.id)) return false; // another teacher's student
    return true;
  });
  if (!addable.length) return fail("noStudents");

  const cap = checkEnroll(facts.memberIds.length, facts.capacity, addable.length, allowOverCapacity);
  if (!cap.ok) return { ...fail("overCapacity"), needsConfirm: true, overBy: cap.overBy };

  await db.$transaction(async (tx) => {
    for (const s of addable) {
      const e = await tx.enrollment.create({ data: { studentId: s.id, groupId } });
      await audit({ actorId: actor.id, action: "enrollment.create", entityType: "Enrollment", entityId: e.id, metadata: { groupId, studentId: s.id } }, tx);
    }
  });
  refresh();
  return { ok: true as const, added: addable.length };
}

export async function removeStudentFromGroupAction(groupId: string, studentId: string) {
  const actor = await staffActor();
  const facts = await groupPermissionFacts(groupId);
  if (!actor || !facts) return fail("notFound");
  if (!can(actor, "group:manageStudents", { teacherId: facts.teacherId })) return fail("forbidden");
  const enr = await db.enrollment.findFirst({ where: { groupId, studentId, status: "ACTIVE" }, select: { id: true } });
  if (!enr) return fail("notFound");
  await db.$transaction(async (tx) => {
    await tx.enrollment.update({ where: { id: enr.id }, data: { status: "LEFT", leftAt: new Date() } });
    await audit({ actorId: actor.id, action: "enrollment.leave", entityType: "Enrollment", entityId: enr.id, metadata: { groupId, studentId } }, tx);
  });
  refresh();
  return { ok: true as const };
}

export async function transferStudentAction(fromGroupId: string, input: unknown, allowOverCapacity = false) {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = transferSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, errors: fieldErrors(parsed.error) };
  const { studentId, toGroupId, note } = parsed.data;
  if (toGroupId === fromGroupId) return fail("sameGroup");
  const [from, to] = await Promise.all([groupPermissionFacts(fromGroupId), groupPermissionFacts(toGroupId)]);
  if (!from || !to) return fail("notFound");
  // both ends must be manageable: teachers can only move students between their own groups
  if (!can(actor, "group:manageStudents", { teacherId: from.teacherId }) || !can(actor, "group:manageStudents", { teacherId: to.teacherId })) return fail("forbidden");
  if (to.status === "ARCHIVED") return fail("groupArchived");
  const enr = await db.enrollment.findFirst({ where: { groupId: fromGroupId, studentId, status: "ACTIVE" }, select: { id: true } });
  if (!enr) return fail("notFound");
  if (to.memberIds.includes(studentId)) return fail("alreadyInGroup");
  const cap = checkEnroll(to.memberIds.length, to.capacity, 1, allowOverCapacity);
  if (!cap.ok) return { ...fail("overCapacity"), needsConfirm: true, overBy: cap.overBy };

  await db.$transaction(async (tx) => {
    await tx.enrollment.update({ where: { id: enr.id }, data: { status: "TRANSFERRED", leftAt: new Date(), note } });
    const created = await tx.enrollment.create({ data: { studentId, groupId: toGroupId, note } });
    await audit({ actorId: actor.id, action: "enrollment.transfer", entityType: "Enrollment", entityId: created.id, metadata: { studentId, from: fromGroupId, to: toGroupId, note } }, tx);
  });
  refresh();
  return { ok: true as const };
}
