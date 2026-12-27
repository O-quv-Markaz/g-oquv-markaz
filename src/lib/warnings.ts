import "server-only";
import { absentRun, attendancePercent } from "./attendance-core";
import { lessonKey } from "./attendance-core";
import { loadCancelled } from "./attendance-db";
import { getBillingSettings } from "./billing-db";
import { addDays } from "./billing-core";
import { db } from "./db";
import { getNotifySettings } from "./notify-settings";
import { notify } from "./notifications";
import type { NotificationType } from "./notifications-core";
import { enqueue, enqueueForGuardians } from "./outbox";
import { notifyParentsOf } from "./parent-notify";
import { addDaysToKey, localDateKey } from "./schedule";
import { dueSoonNow, lowAttendanceReason, overdueStep, weekKey } from "./telegram-core";

type P = Record<string, string | number>;
/**
 * Idempotency ledger for in-app warnings: an IN_APP outbox row with a unique key. Returns true the first time an event is seen
 * (then the caller sends the notification), false when it was already handled, so reruns and parallel runs never duplicate.
 */
async function claim(dedupeKey: string, userId: string, type: NotificationType, payload: P, now: Date): Promise<boolean> {
  const row = await enqueue({ channel: "IN_APP", userId, chatId: "", templateKey: type, payload, text: "", dedupeKey, immediate: true, now });
  if (!row) return false;
  await db.outbox.update({ where: { id: row.id }, data: { status: "SENT", sentAt: now } });
  return true;
}
async function sendTo(userId: string, key: string, type: NotificationType, payload: P, now: Date) {
  if (await claim(key, userId, type, payload, now)) { await notify(userId, type, payload); return 1; }
  return 0;
}

export interface WarningCounts { absence: number; low: number; due: number; overdue: number }
/** (a) absence notices, (b) low attendance, (c) payment reminders. All configurable, all idempotent per event. */
export async function runWarnings(now: Date): Promise<WarningCounts> {
  const s = await getNotifySettings(), out: WarningCounts = { absence: 0, low: 0, due: 0, overdue: 0 };
  const today = localDateKey(now), nowHm = new Date(now.getTime() + 5 * 3600_000).toISOString().slice(11, 16);

  // ---- (a) absence: finalized ABSENT lessons of the last 3 days; never EXCUSED (different status), never cancelled / holiday lessons
  if (s.absenceEnabled && (s.absenceToGuardian || s.absenceToStudent || s.parentNotices)) {
    const from = addDaysToKey(today, -3);
    const rows = await db.attendance.findMany({ where: { status: "ABSENT", lessonDate: { gte: from, lte: today }, student: { status: "ACTIVE" } }, include: { student: { select: { id: true, fullName: true } }, group: { select: { name: true } } } });
    const cancelled = new Set((await loadCancelled([...new Set(rows.map((r) => r.groupId))], from, today)).keys());
    for (const r of rows) {
      if (cancelled.has(lessonKey(r.groupId, r.scheduleId, r.lessonDate))) continue;
      if (r.lessonDate === today && r.endTime > nowHm) continue; // not finalized yet (a manual mark while the lesson runs)
      const payload: P = { student: r.student.fullName, group: r.group.name, date: r.lessonDate };
      if (s.absenceToGuardian) out.absence += await enqueueForGuardians(r.studentId, "ABSENCE_NOTICE", payload, `absence:${r.id}`);
      if (s.absenceToStudent) out.absence += await sendTo(r.studentId, `absence:${r.id}:s`, "ABSENCE_NOTICE", { ...payload, self: 1 }, now);
      if (s.parentNotices) out.absence += await notifyParentsOf(r.studentId, "ABSENCE_NOTICE", payload, `absence:${r.id}`, { now }); // parents with an account
    }
  }

  // ---- (b) low attendance: the unified rate over the window, or N absences in a row; at most once a week per student
  if (s.lowEnabled) {
    const from = addDaysToKey(today, -s.lowDays);
    const rows = await db.attendance.findMany({ where: { lessonDate: { gte: from, lte: today }, student: { status: "ACTIVE" } }, orderBy: [{ lessonDate: "desc" }, { startTime: "desc" }], select: { studentId: true, status: true, groupId: true } });
    const by = new Map<string, { status: string }[]>();
    for (const r of rows) (by.get(r.studentId) ?? by.set(r.studentId, []).get(r.studentId)!).push(r);
    const week = weekKey(today);
    for (const [studentId, list] of by) {
      if (!list.some((r) => r.status === "ABSENT")) continue;
      const percent = attendancePercent(list), run = absentRun(list);
      const reason = lowAttendanceReason(percent, run, list.filter((r) => r.status !== "EXCUSED").length, { rateBelow: s.lowRate, windowDays: s.lowDays, absentRun: s.lowRun });
      if (!reason) continue;
      const st = await db.user.findUnique({ where: { id: studentId }, select: { fullName: true, enrollments: { where: { status: "ACTIVE" }, select: { group: { select: { teacherId: true } } } } } });
      if (!st) continue;
      const payload: P = { student: st.fullName, rate: percent ?? 0, days: s.lowDays, reason, run };
      const key = `low:${studentId}:${week}`;
      const staff = new Set<string>();
      if (s.lowToTeacher) for (const e of st.enrollments) if (e.group.teacherId) staff.add(e.group.teacherId);
      if (s.lowToAdmin) for (const a of await db.user.findMany({ where: { role: "ADMIN", status: "ACTIVE" }, select: { id: true } })) staff.add(a.id);
      for (const id of staff) out.low += await sendTo(id, `${key}:u:${id}`, "LOW_ATTENDANCE", payload, now);
      if (s.lowToGuardian) out.low += await enqueueForGuardians(studentId, "LOW_ATTENDANCE", payload, key);
    }
  }

  // ---- (c) payment reminders: due soon (N days before) and overdue (every X days after the grace period, at most Y times)
  if (s.dueEnabled || s.overdueEnabled) {
    const { graceDays } = await getBillingSettings();
    const horizon = addDays(today, Math.max(s.dueDays, 0));
    const invs = await db.invoice.findMany({ where: { dueDate: { lte: horizon }, status: { not: "PAID" }, student: { status: "ACTIVE" } }, include: { student: { select: { id: true, fullName: true } } } });
    const groups = new Map((await db.group.findMany({ where: { id: { in: [...new Set(invs.map((i) => i.groupId))] } }, select: { id: true, name: true } })).map((g) => [g.id, g.name]));
    for (const inv of invs) {
      const owed = inv.amount - inv.paidAmount; if (owed <= 0) continue;
      const payload: P = { student: inv.student.fullName, amount: owed.toLocaleString("en-US").replace(/,/g, " "), due: inv.dueDate, group: groups.get(inv.groupId) ?? "" };
      if (s.dueEnabled && dueSoonNow(inv.dueDate, today, s.dueDays)) {
        out.due += await sendTo(inv.studentId, `due:${inv.id}`, "PAYMENT_DUE_SOON", payload, now);
        if (s.payToGuardian) out.due += await enqueueForGuardians(inv.studentId, "PAYMENT_DUE_SOON", payload, `due:${inv.id}`);
        if (s.parentNotices) out.due += await notifyParentsOf(inv.studentId, "PAYMENT_DUE_SOON", payload, `due:${inv.id}`, { now });
      }
      const step = s.overdueEnabled ? overdueStep(inv.dueDate, graceDays, today, s.overdueEvery, s.overdueMax) : 0;
      if (step > 0) {
        out.overdue += await sendTo(inv.studentId, `over:${inv.id}:${step}`, "PAYMENT_OVERDUE", payload, now);
        if (s.payToGuardian) out.overdue += await enqueueForGuardians(inv.studentId, "PAYMENT_OVERDUE", payload, `over:${inv.id}:${step}`);
        if (s.parentNotices) out.overdue += await notifyParentsOf(inv.studentId, "PAYMENT_OVERDUE", payload, `over:${inv.id}:${step}`, { now });
      }
    }
  }
  return out;
}
