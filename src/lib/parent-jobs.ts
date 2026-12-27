import "server-only";
import { attendancePercent, lessonKey } from "./attendance-core";
import { finalizeRecent, loadAttGroups, loadCancelled } from "./attendance-db";
import { getStudentBilling } from "./billing-views";
import { db } from "./db";
import { percentOfMax } from "./homework-core";
import { getNotifySettings } from "./notify-settings";
import { parentNotifyReady } from "./parent-core";
import { notifyParentsOf, heldPast } from "./parent-notify";
import { enqueue, guardianChats, renderText } from "./outbox";
import { addDaysToKey, getLessonsForDate, localDateKey } from "./schedule";
import { weekKey } from "./telegram-core";

type P = Record<string, string | number>;
const money = (n: number) => n.toLocaleString("en-US").replace(/,/g, " ");

export interface WeeklyReport {
  student: string; from: string; to: string;
  attendance: { percent: number | null; absent: number; late: number };
  homework: { total: number; submitted: number; averagePercent: number | null; gradedCount: number };
  quiz: { count: number; averagePercent: number | null };
  payment: { owed: number; overdue: number };
}
/** The last 7 days (today included) of one child: attendance, homework due in the window, graded work, tests, and what is owed now. */
export async function weeklyReport(studentId: string, now: Date): Promise<WeeklyReport | null> {
  const st = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, fullName: true, enrollments: { where: { status: "ACTIVE" }, select: { groupId: true, group: { select: { status: true } } } } } });
  if (!st) return null;
  const to = localDateKey(now), from = addDaysToKey(to, -6);
  const groupIds = st.enrollments.filter((e) => e.group.status === "ACTIVE").map((e) => e.groupId);
  await finalizeRecent(groupIds, now, 8).catch(() => undefined); // closes ended lessons so a missed one is counted as absent
  const [att, due, graded, attempts, billing] = await Promise.all([
    db.attendance.findMany({ where: { studentId, lessonDate: { gte: from, lte: to } }, select: { status: true, lateMinutes: true } }),
    db.assignment.findMany({ where: { groupId: { in: st.enrollments.map((e) => e.groupId) }, status: { in: ["PUBLISHED", "CLOSED"] }, dueAt: { gte: new Date(now.getTime() - 7 * 86_400_000), lte: now } }, select: { id: true, submissions: { where: { studentId }, select: { id: true } } } }),
    db.submission.findMany({ where: { studentId, status: "GRADED", gradedAt: { gte: new Date(now.getTime() - 7 * 86_400_000), lte: now } }, select: { score: true, assignment: { select: { maxScore: true } } } }),
    db.quizAttempt.findMany({ where: { studentId, status: "SUBMITTED", submittedAt: { gte: new Date(now.getTime() - 7 * 86_400_000), lte: now } }, select: { percent: true } }),
    getStudentBilling(studentId, now),
  ]);
  const pcts = graded.filter((g) => g.score !== null).map((g) => percentOfMax(g.score!, g.assignment.maxScore));
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
  return {
    student: st.fullName, from, to,
    attendance: { percent: attendancePercent(att), absent: att.filter((a) => a.status === "ABSENT").length, late: att.filter((a) => a.status === "PRESENT" && a.lateMinutes > 0).length },
    homework: { total: due.length, submitted: due.filter((d) => d.submissions.length > 0).length, averagePercent: avg(pcts), gradedCount: pcts.length },
    quiz: { count: attempts.length, averagePercent: avg(attempts.map((a) => a.percent)) },
    payment: { owed: billing.totalOutstanding, overdue: billing.overdueAmount },
  };
}
/** The message payload of a report (language-neutral values; the template adds the words). */
export function weeklyPayload(r: WeeklyReport): P {
  const pc = (n: number | null) => (n === null ? "–" : `${n}%`);
  return {
    student: r.student, from: r.from, to: r.to, rate: pc(r.attendance.percent), absent: r.attendance.absent, late: r.attendance.late,
    hwDone: r.homework.submitted, hwTotal: r.homework.total, hwAvg: pc(r.homework.averagePercent), quizAvg: r.quiz.count ? pc(r.quiz.averagePercent) : "–",
    owed: r.payment.owed > 0 ? money(r.payment.owed) : "0", overdue: r.payment.overdue > 0 ? 1 : 0,
  };
}

// ---------------------------------------------------------------- guardians (the legacy Telegram parents without an account) get the same messages
async function guardianCopy(studentId: string, type: "LESSON_REMINDER" | "PARENT_WEEKLY", payload: () => Promise<P>, key: string, now: Date, notAfter?: Date) {
  const chats = await guardianChats(studentId);
  if (!chats.length) return 0;
  if (notAfter && (await heldPast(now, notAfter))) return 0;
  const pending: typeof chats = [];
  for (const g of chats) if (!(await db.outbox.findUnique({ where: { dedupeKey: `${key}:g:${g.id}` }, select: { id: true } }))) pending.push(g);
  if (!pending.length) return 0;
  const body = { ...(await payload()), child: studentId };
  let n = 0;
  for (const g of pending) if (await enqueue({ guardianId: g.id, chatId: g.chatId, templateKey: type, payload: body, text: renderText(type, body, g.language), dedupeKey: `${key}:g:${g.id}`, now })) n++;
  return n;
}

// ---------------------------------------------------------------- lesson reminders
export async function runLessonReminders(now: Date): Promise<number> {
  const s = await getNotifySettings();
  if (!s.parentNotices || !s.lessonReminderEnabled) return 0;
  const today = localDateKey(now);
  const groups = await loadAttGroups({ status: "ACTIVE", enrollments: { some: { status: "ACTIVE", student: { status: "ACTIVE", OR: [{ parentLinks: { some: { status: "ACTIVE" } } }, { guardianPhone: { not: null } }] } } } });
  if (!groups.length) return 0;
  const cancelled = await loadCancelled(groups.map((g) => g.id), today, today);
  const lead = s.lessonReminderMinutes * 60_000;
  let sent = 0;
  for (const l of getLessonsForDate(groups, today)) {
    if (!(l.startsAt.getTime() > now.getTime() && l.startsAt.getTime() - lead <= now.getTime())) continue;
    if (cancelled.has(lessonKey(l.groupId, l.scheduleId ?? "", today))) continue;
    const g = groups.find((x) => x.id === l.groupId)!;
    const minutes = Math.max(1, Math.round((l.startsAt.getTime() - now.getTime()) / 60_000));
    const members = await db.enrollment.findMany({ where: { groupId: g.id, status: "ACTIVE", student: { status: "ACTIVE", role: "STUDENT" } }, select: { student: { select: { id: true, fullName: true } } } });
    for (const { student } of members) {
      const key = `rem:${l.groupId}:${l.scheduleId}:${today}:${student.id}`;
      const body: P = { student: student.fullName, group: g.name, room: g.room ?? "", time: l.startTime, date: today, minutes };
      sent += await notifyParentsOf(student.id, "LESSON_REMINDER", body, key, { now, telegramNotAfter: l.startsAt });
      sent += await guardianCopy(student.id, "LESSON_REMINDER", async () => body, key, now, l.startsAt);
    }
  }
  return sent;
}

// ---------------------------------------------------------------- the weekly report
let weeklyDoneFor = "";
export async function runWeeklyReports(now: Date): Promise<number> {
  const s = await getNotifySettings();
  if (!s.parentNotices || !s.weeklyEnabled) return 0;
  const today = localDateKey(now), week = weekKey(today);
  if (weeklyDoneFor === week) return 0; // this process already finished this week (the database ledger also protects other processes)
  if (!parentNotifyReady(now, s.weeklyDay, s.weeklyTime)) return 0;
  const students = await db.user.findMany({ where: { role: "STUDENT", status: "ACTIVE", OR: [{ parentLinks: { some: { status: "ACTIVE", parent: { status: "ACTIVE" } } } }, { guardianPhone: { not: null } }] }, select: { id: true } });
  let sent = 0;
  for (const { id } of students) {
    const key = `weekly:${id}:${week}`;
    let memo: P | null = null;
    const payload = async () => (memo ??= weeklyPayload((await weeklyReport(id, now))!));
    sent += await notifyParentsOf(id, "PARENT_WEEKLY", payload, key, { now });
    sent += await guardianCopy(id, "PARENT_WEEKLY", payload, key, now);
  }
  weeklyDoneFor = week;
  return sent;
}
export const resetWeeklyMemo = () => { weeklyDoneFor = ""; };

export async function runParentJobs(now: Date) {
  const reminders = await runLessonReminders(now).catch(() => 0);
  const weekly = await runWeeklyReports(now).catch(() => 0);
  return { reminders, weekly };
}
