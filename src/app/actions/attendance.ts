"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, staffActor } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { finalizeRecent, resetFinalizeThrottle } from "@/lib/attendance-db";
import { getNow } from "@/lib/now";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { groupPermissionFacts } from "@/lib/queries";
import { localDateKey, weekdayOfKey } from "@/lib/schedule";
import { awardAttendance, voidAttendance } from "@/lib/xp";

const refresh = () => { resetFinalizeThrottle(); revalidatePath("/", "layout"); };
type Result = { ok: true } | { ok: false; errors: Record<string, string> };

const lessonRef = z.object({
  groupId: z.string().min(1), scheduleId: z.string().min(1), lessonDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateInvalid"),
});
const reason = z.string().trim().min(3, "reasonRequired").max(200, "reasonRequired");

/** The lesson must exist in the group's timetable on that weekday and inside the group's dates. */
async function findLesson(groupId: string, scheduleId: string, lessonDate: string) {
  const g = await db.group.findUnique({ where: { id: groupId }, select: { teacherId: true, status: true, startDate: true, endDate: true, schedule: { select: { id: true, weekday: true, startTime: true, endTime: true } } } });
  if (!g) return null;
  const row = g.schedule.find((s) => s.id === scheduleId);
  if (!row || row.weekday !== weekdayOfKey(lessonDate)) return null;
  if (lessonDate < localDateKey(g.startDate) || (g.endDate && lessonDate > localDateKey(g.endDate))) return null;
  return { group: g, row };
}

/** Teacher (own group) or admin sets PRESENT, ABSENT or EXCUSED for one student and lesson. Reason is mandatory. */
export async function overrideAttendanceAction(input: unknown): Promise<Result> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = lessonRef.extend({ studentId: z.string().min(1), status: z.enum(["PRESENT", "ABSENT", "EXCUSED"]), reason }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "form", i.message])) };
  const d = parsed.data;
  const found = await findLesson(d.groupId, d.scheduleId, d.lessonDate);
  if (!found) return fail("lessonInvalid");
  if (!can(actor, "attendance:override", { teacherId: found.group.teacherId })) return fail("forbidden");
  const cancelled = await db.lessonException.findUnique({ where: { groupId_scheduleId_lessonDate: { groupId: d.groupId, scheduleId: d.scheduleId, lessonDate: d.lessonDate } } });
  if (cancelled) return fail("lessonCancelled");
  const enrolled = await db.enrollment.findFirst({ where: { groupId: d.groupId, studentId: d.studentId }, select: { id: true } });
  if (!enrolled) return fail("notEnrolled");

  const where = { studentId: d.studentId, groupId: d.groupId, scheduleId: d.scheduleId, lessonDate: d.lessonDate };
  const before = await db.attendance.findUnique({ where: { studentId_groupId_scheduleId_lessonDate: where } });
  // overriding a location-flagged scan also settles the flag
  const settle = (pending: string | null | undefined) => (pending === "PENDING" ? (d.status === "PRESENT" ? "CONFIRMED" : "REJECTED") : undefined);
  await db.$transaction(async (tx) => {
    await tx.attendance.upsert({
      where: { studentId_groupId_scheduleId_lessonDate: where },
      create: { ...where, startTime: found.row.startTime, endTime: found.row.endTime, status: d.status, source: "MANUAL", markedById: actor.id, note: d.reason },
      update: {
        status: d.status, source: "MANUAL", markedById: actor.id, note: d.reason, lateMinutes: d.status === "PRESENT" ? before?.lateMinutes ?? 0 : 0,
        checkInReviewStatus: settle(before?.checkInReviewStatus), checkOutReviewStatus: settle(before?.checkOutReviewStatus),
      },
    });
    await audit({ actorId: actor.id, action: "attendance.override", entityType: "Attendance", entityId: `${d.groupId}:${d.lessonDate}:${d.studentId}`, metadata: { ...where, from: before?.status ?? null, to: d.status, reason: d.reason } }, tx);
  });
  // PRESENT (manual) gives the student +5 XP once per lesson occurrence; ABSENT / EXCUSED never do
  if (d.status === "PRESENT") await awardAttendance(d.studentId, d.groupId, d.scheduleId, d.lessonDate, getNow());
  refresh();
  return { ok: true };
}

/** Confirm or reject a location-flagged scan. Rejecting turns the record into ABSENT (reason required, logged). */
export async function reviewLocationAction(input: unknown): Promise<Result> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = z.object({ attendanceId: z.string().min(1), side: z.enum(["in", "out"]), decision: z.enum(["CONFIRMED", "REJECTED"]), reason: z.string().trim().max(200).optional() }).safeParse(input);
  if (!parsed.success) return fail("invalid");
  const d = parsed.data;
  if (d.decision === "REJECTED" && (d.reason?.length ?? 0) < 3) return { ok: false, errors: { reason: "reasonRequired" } };
  const a = await db.attendance.findUnique({ where: { id: d.attendanceId }, include: { group: { select: { teacherId: true } } } });
  if (!a) return fail("notFound");
  if (!can(actor, "attendance:override", { teacherId: a.group.teacherId })) return fail("forbidden");
  const current = d.side === "in" ? a.checkInReviewStatus : a.checkOutReviewStatus;
  if (current !== "PENDING") return fail("alreadyReviewed");

  const field = d.side === "in" ? "checkInReviewStatus" : "checkOutReviewStatus";
  await db.$transaction(async (tx) => {
    await tx.attendance.update({
      where: { id: a.id },
      data: d.decision === "CONFIRMED" ? { [field]: "CONFIRMED" } : { [field]: "REJECTED", status: "ABSENT", source: "MANUAL", markedById: actor.id, note: d.reason },
    });
    await audit({ actorId: actor.id, action: d.decision === "CONFIRMED" ? "attendance.location.confirm" : "attendance.location.reject", entityType: "Attendance", entityId: a.id, metadata: { side: d.side, studentId: a.studentId, groupId: a.groupId, lessonDate: a.lessonDate, reason: d.reason ?? null } }, tx);
  });
  // a rejected scan no longer counts as presence: take back the +5 XP it earned (idempotent)
  if (d.decision === "REJECTED") await voidAttendance(a.studentId, a.groupId, a.scheduleId, a.lessonDate, getNow());
  refresh();
  return { ok: true };
}

/** Cancel one lesson occurrence (holiday, sickness). It then has no windows and creates no absences. */
export async function cancelLessonAction(input: unknown): Promise<Result> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = lessonRef.extend({ reason }).safeParse(input);
  if (!parsed.success) return { ok: false, errors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "form", i.message])) };
  const d = parsed.data;
  const found = await findLesson(d.groupId, d.scheduleId, d.lessonDate);
  if (!found) return fail("lessonInvalid");
  if (!can(actor, "lesson:cancel", { teacherId: found.group.teacherId })) return fail("forbidden");
  const key = { groupId: d.groupId, scheduleId: d.scheduleId, lessonDate: d.lessonDate };
  if (await db.lessonException.findUnique({ where: { groupId_scheduleId_lessonDate: key } })) return fail("alreadyCancelled");
  await db.$transaction(async (tx) => {
    await tx.lessonException.create({ data: { ...key, type: "CANCELLED", reason: d.reason, createdById: actor.id } });
    // absences the system already created for this lesson no longer apply
    const removed = await tx.attendance.deleteMany({ where: { ...key, source: "SYSTEM", status: "ABSENT", checkInAt: null, checkOutAt: null } });
    await audit({ actorId: actor.id, action: "lesson.cancel", entityType: "Group", entityId: d.groupId, metadata: { ...key, reason: d.reason, systemAbsencesRemoved: removed.count } }, tx);
  });
  refresh();
  return { ok: true };
}

/** Admin only: bring a cancelled lesson back. Absences are recreated by finalization when its windows have passed. */
export async function uncancelLessonAction(input: unknown): Promise<Result> {
  const actor = await staffActor();
  if (!actor) return fail("forbidden");
  const parsed = lessonRef.safeParse(input);
  if (!parsed.success) return fail("invalid");
  const d = parsed.data;
  const facts = await groupPermissionFacts(d.groupId);
  if (!facts || !can(actor, "lesson:uncancel", { teacherId: facts.teacherId })) return fail("forbidden");
  const key = { groupId: d.groupId, scheduleId: d.scheduleId, lessonDate: d.lessonDate };
  const ex = await db.lessonException.findUnique({ where: { groupId_scheduleId_lessonDate: key } });
  if (!ex) return fail("notFound");
  await db.$transaction(async (tx) => {
    await tx.lessonException.delete({ where: { id: ex.id } });
    await audit({ actorId: actor.id, action: "lesson.uncancel", entityType: "Group", entityId: d.groupId, metadata: { ...key, wasReason: ex.reason } }, tx);
  });
  refresh();
  // if the lesson's windows have already passed, its absences are created right away
  await finalizeRecent([d.groupId], getNow(), 60, false);
  return { ok: true };
}
