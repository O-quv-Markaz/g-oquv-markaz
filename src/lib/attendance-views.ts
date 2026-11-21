import "server-only";
import { Prisma } from "@prisma/client";
import {
  absentRun, attendancePercent, attendanceStreak, isEligible, lessonKey, lessonsAround, phaseOf, toLessonCtx,
  type EnrolledPeriod, type LessonCtx,
} from "./attendance-core";
import { finalizeRange, finalizeRecent, keyOfAttendance, loadAttGroups, loadCancelled, type AttGroup } from "./attendance-db";
import type {
  Board, BoardLesson, BoardStudent, CardLesson, CardRecord, CellState, DayItem, LocEvidence, Sheet, SheetCell, SheetLesson, Summary,
  StudentAttendanceData, StudentCardData, WindowsIso,
} from "./attendance-types";
import { db } from "./db";
import { addDaysToKey, getLessonsForDate, localDateKey } from "./schedule";

const iso = (d: Date | null) => (d ? d.toISOString() : null);
export const windowsIso = (l: LessonCtx): WindowsIso => ({
  checkInOpensAt: l.windows.checkInOpensAt.toISOString(), checkInClosesAt: l.windows.checkInClosesAt.toISOString(),
  checkOutOpensAt: l.windows.checkOutOpensAt.toISOString(), checkOutClosesAt: l.windows.checkOutClosesAt.toISOString(),
});
const loc = (status: string, distance: number | null, review: string | null): LocEvidence | null => (status === "NOT_CHECKED" ? null : { status, distance, review });
const nameOrder = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

type Actor = { id: string; role: string };

/* ------------------------------------ live board ------------------------------------ */

export async function getBoard(actor: Actor, now: Date): Promise<Board> {
  const groups = await loadAttGroups({ status: "ACTIVE", ...(actor.role === "TEACHER" ? { teacherId: actor.id } : {}) });
  const ids = groups.map((g) => g.id);
  const today = localDateKey(now);
  await finalizeRecent(ids, now, 2);
  const cancelled = await loadCancelled(ids, addDaysToKey(today, -1), addDaysToKey(today, 1));
  const lessons = lessonsAround(groups, new Set(cancelled.keys()), now, 1, 0).filter((l) => l.dateKey === today || phaseOf(l, now) !== "finished");
  if (!lessons.length) return { now: now.toISOString(), today, lessons: [] };

  const dates = [...new Set(lessons.map((l) => l.dateKey))].sort();
  const gids = [...new Set(lessons.map((l) => l.groupId))];
  const [enrolls, rows, teachers] = await Promise.all([
    db.enrollment.findMany({ where: { groupId: { in: gids } }, select: { groupId: true, studentId: true, joinedAt: true, leftAt: true } }),
    db.attendance.findMany({ where: { groupId: { in: gids }, lessonDate: { gte: dates[0]!, lte: dates[dates.length - 1]! } } }),
    db.user.findMany({ where: { id: { in: groups.map((g) => g.teacherId).filter((x): x is string => !!x) } }, select: { id: true, fullName: true } }),
  ]);
  const studentIds = [...new Set([...enrolls.map((e) => e.studentId), ...rows.map((r) => r.studentId)])];
  const users = await db.user.findMany({ where: { id: { in: studentIds } }, select: { id: true, fullName: true, avatarUrl: true } });
  const userById = new Map(users.map((u) => [u.id, u]));
  const teacherName = new Map(teachers.map((t) => [t.id, t.fullName]));

  const out: BoardLesson[] = lessons.map((l) => {
    const g = groups.find((x) => x.id === l.groupId)!;
    const recs = rows.filter((r) => keyOfAttendance(r) === l.key);
    const recByStudent = new Map(recs.map((r) => [r.studentId, r]));
    const eligible = new Set(enrolls.filter((e) => e.groupId === l.groupId && isEligible(e, l)).map((e) => e.studentId));
    const ids2 = new Set([...eligible, ...recs.map((r) => r.studentId)]);
    const students: BoardStudent[] = [...ids2].map((id) => {
      const u = userById.get(id);
      const r = recByStudent.get(id);
      return {
        id, name: u?.fullName ?? "?", avatarUrl: u?.avatarUrl ?? null, attendanceId: r?.id ?? null,
        status: (r?.status as BoardStudent["status"]) ?? null, source: r?.source ?? null,
        checkInAt: iso(r?.checkInAt ?? null), lateMinutes: r?.lateMinutes ?? 0, checkOutAt: iso(r?.checkOutAt ?? null),
        noCheckOut: r?.noCheckOut ?? false, note: r?.note ?? null,
        locIn: r ? loc(r.checkInLocationStatus, r.checkInDistanceMeters, r.checkInReviewStatus) : null,
        locOut: r ? loc(r.checkOutLocationStatus, r.checkOutDistanceMeters, r.checkOutReviewStatus) : null,
      };
    }).sort(nameOrder);
    return {
      key: l.key, groupId: l.groupId, groupName: l.groupName, scheduleId: l.scheduleId ?? "", dateKey: l.dateKey, startTime: l.startTime, endTime: l.endTime,
      room: g.room, teacherName: g.teacherId ? teacherName.get(g.teacherId) ?? null : null, startsAt: l.startsAt.toISOString(), endsAt: l.endsAt.toISOString(),
      windows: windowsIso(l), phase: phaseOf(l, now), cancelled: l.cancelled, cancelReason: cancelled.get(l.key) ?? null,
      checkedIn: recs.filter((r) => r.checkInAt && r.status === "PRESENT").length, total: students.length, students,
    };
  });
  return { now: now.toISOString(), today, lessons: out };
}

/* ------------------------------------- group sheet ------------------------------------- */

export function monthRange(month: string): { first: string; last: string } {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { first: `${month}-01`, last: `${month}-${String(last).padStart(2, "0")}` };
}
export const isMonth = (s: string | undefined): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export async function getSheet(groupId: string, month: string, now: Date): Promise<Sheet | null> {
  const groups = await loadAttGroups({ id: groupId });
  const g = groups[0];
  if (!g) return null;
  const { first, last } = monthRange(month);
  const today = localDateKey(now);
  if (g.status === "ACTIVE") await finalizeRange([groupId], first, last < today ? last : today, now);

  const cancelled = await loadCancelled([groupId], first, last);
  // archived groups keep their history: generate their past lessons as if active
  const forLessons: AttGroup = { ...g, status: "ACTIVE" };
  const ctxs: LessonCtx[] = [];
  for (let d = first; d <= last; d = addDaysToKey(d, 1)) for (const l of getLessonsForDate([forLessons], d)) ctxs.push(toLessonCtx(forLessons, l, new Set(cancelled.keys())));

  const [rows, enrolls] = await Promise.all([
    db.attendance.findMany({ where: { groupId, lessonDate: { gte: first, lte: last } } }),
    db.enrollment.findMany({ where: { groupId }, select: { studentId: true, joinedAt: true, leftAt: true } }),
  ]);
  const monthStart = new Date(`${first}T00:00:00+05:00`), monthEnd = new Date(`${last}T23:59:59+05:00`);
  const inMonth = enrolls.filter((e) => e.joinedAt <= monthEnd && (!e.leftAt || e.leftAt >= monthStart));
  const ids = [...new Set([...inMonth.map((e) => e.studentId), ...rows.map((r) => r.studentId)])];
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true, avatarUrl: true } });
  const recByKey = new Map(rows.map((r) => [`${r.studentId}|${keyOfAttendance(r)}`, r]));

  const cellOf = (studentId: string, l: LessonCtx): SheetCell => {
    const blank = { lateMinutes: 0, flagged: false, noCheckOut: false, note: null, source: null, status: null };
    if (l.cancelled) return { ...blank, state: "cancelled" };
    const r = recByKey.get(`${studentId}|${l.key}`);
    if (r) {
      const flagged = r.checkInReviewStatus === "PENDING" || r.checkOutReviewStatus === "PENDING";
      const state: CellState = r.status === "PRESENT" ? (r.lateMinutes > 0 ? "late" : "present") : r.status === "EXCUSED" ? "excused" : "absent";
      return { state, lateMinutes: r.lateMinutes, flagged, noCheckOut: r.noCheckOut, note: r.note, source: r.source, status: r.status };
    }
    const mine: EnrolledPeriod[] = enrolls.filter((e) => e.studentId === studentId);
    if (!mine.some((p) => isEligible(p, l))) return { ...blank, state: "na" };
    return { ...blank, state: "notyet" };
  };

  const students = users.map((u) => {
    const cells: Record<string, SheetCell> = {};
    for (const l of ctxs) cells[l.key] = cellOf(u.id, l);
    const results = Object.values(cells).map((c) => ({ status: c.state === "present" || c.state === "late" ? "PRESENT" : c.state === "absent" ? "ABSENT" : "X" }));
    return { id: u.id, name: u.fullName, avatarUrl: u.avatarUrl, percent: attendancePercent(results), cells };
  }).sort(nameOrder);

  const lessons: SheetLesson[] = ctxs.map((l) => {
    const results = students.map((s) => s.cells[l.key]!).filter((c) => c.state === "present" || c.state === "late" || c.state === "absent")
      .map((c) => ({ status: c.state === "absent" ? "ABSENT" : "PRESENT" }));
    return { key: l.key, scheduleId: l.scheduleId ?? "", dateKey: l.dateKey, startTime: l.startTime, endTime: l.endTime, cancelled: l.cancelled, cancelReason: cancelled.get(l.key) ?? null, percent: attendancePercent(results) };
  });
  return { month, groupId, groupName: g.name, lessons, students, now: now.toISOString() };
}

/* ---------------------------------- one student's data ---------------------------------- */

export async function getStudentAttendance(studentId: string, month: string, now: Date): Promise<StudentAttendanceData> {
  const today = localDateKey(now);
  const enr = await db.enrollment.findMany({ where: { studentId }, select: { status: true, group: { select: { id: true, status: true } } } });
  const activeIds = [...new Set(enr.filter((e) => e.status === "ACTIVE" && e.group.status === "ACTIVE").map((e) => e.group.id))];
  await finalizeRecent(activeIds, now, 45);

  const all = await db.attendance.findMany({
    where: { studentId }, orderBy: [{ lessonDate: "desc" }, { startTime: "desc" }], take: 400,
    include: { group: { select: { name: true } } },
  });
  const item = (r: (typeof all)[number]): DayItem & { dateKey: string } => ({
    dateKey: r.lessonDate, status: r.status as DayItem["status"], late: r.lateMinutes, groupName: r.group.name, startTime: r.startTime, endTime: r.endTime,
    checkInAt: iso(r.checkInAt), checkOutAt: iso(r.checkOutAt), noCheckOut: r.noCheckOut,
    flagged: r.checkInReviewStatus === "PENDING" || r.checkOutReviewStatus === "PENDING",
  });
  const { first, last } = monthRange(month);
  const days: Record<string, DayItem[]> = {};
  const push = (k: string, it: DayItem) => { (days[k] ??= []).push(it); };
  const seen = new Set<string>();
  for (const r of all.filter((x) => x.lessonDate >= first && x.lessonDate <= last)) { push(r.lessonDate, item(r)); seen.add(`${r.groupId}|${r.scheduleId}|${r.lessonDate}`); }

  // planned / cancelled lessons of the active groups in this month that have no record yet
  const groups = await loadAttGroups({ id: { in: activeIds }, status: "ACTIVE" });
  const cancelled = await loadCancelled(activeIds, first, last);
  for (let d = first; d <= last; d = addDaysToKey(d, 1)) {
    for (const l of getLessonsForDate(groups, d)) {
      const k = lessonKey(l.groupId, l.scheduleId, d);
      if (seen.has(k)) continue;
      const g = groups.find((x) => x.id === l.groupId)!;
      const isCancelled = cancelled.has(k);
      if (!isCancelled && d < today) continue; // past lessons without a record are before the student's time in the group
      push(d, { status: isCancelled ? "CANCELLED" : "UPCOMING", late: 0, groupName: g.name, startTime: l.startTime, endTime: l.endTime, checkInAt: null, checkOutAt: null, noCheckOut: false, flagged: false });
    }
  }
  const results = all.map((r) => ({ status: r.status }));
  const present = all.filter((r) => r.status === "PRESENT");
  return {
    month, today, percent: attendancePercent(results), streak: attendanceStreak(results),
    totals: { present: present.length, late: present.filter((r) => r.lateMinutes > 0).length, absent: all.filter((r) => r.status === "ABSENT").length, excused: all.filter((r) => r.status === "EXCUSED").length },
    days, recent: all.slice(0, 15).map(item),
  };
}

/** Real attendance streak for the top bar (consecutive PRESENT lessons). */
export async function studentStreak(studentId: string, now: Date): Promise<number> {
  const enr = await db.enrollment.findMany({ where: { studentId, status: "ACTIVE", group: { status: "ACTIVE" } }, select: { groupId: true } });
  await finalizeRecent(enr.map((e) => e.groupId), now, 30);
  const rows = await db.attendance.findMany({ where: { studentId }, orderBy: [{ lessonDate: "desc" }, { startTime: "desc" }], take: 80, select: { status: true } });
  return attendanceStreak(rows);
}

/** Lessons around now (yesterday .. +7 days) and the student's records for them: the client computes the live phase. */
export async function getStudentCard(studentId: string, now: Date): Promise<StudentCardData> {
  const enr = await db.enrollment.findMany({ where: { studentId, status: "ACTIVE", group: { status: "ACTIVE" } }, select: { groupId: true } });
  const ids = enr.map((e) => e.groupId);
  const groups = await loadAttGroups({ id: { in: ids }, status: "ACTIVE" });
  const today = localDateKey(now);
  const cancelled = await loadCancelled(ids, addDaysToKey(today, -1), addDaysToKey(today, 7));
  const lessons = lessonsAround(groups, new Set(cancelled.keys()), now, 1, 7);
  const rows = ids.length ? await db.attendance.findMany({ where: { studentId, groupId: { in: ids }, lessonDate: { gte: addDaysToKey(today, -1), lte: addDaysToKey(today, 7) } } }) : [];
  const records: Record<string, CardRecord> = {};
  for (const r of rows) records[keyOfAttendance(r)] = { status: r.status, checkInAt: iso(r.checkInAt), checkOutAt: iso(r.checkOutAt), lateMinutes: r.lateMinutes, noCheckOut: r.noCheckOut };
  const cl: CardLesson[] = lessons.map((l) => ({ key: l.key, groupName: l.groupName, dateKey: l.dateKey, startTime: l.startTime, endTime: l.endTime, startsAt: l.startsAt.toISOString(), endsAt: l.endsAt.toISOString(), windows: windowsIso(l), cancelled: l.cancelled }));
  return { now: now.toISOString(), lessons: cl, records };
}

/* ---------------------------------------- summary ---------------------------------------- */

export async function getSummary(actor: Actor, now: Date): Promise<Summary> {
  const groups = await loadAttGroups({ status: "ACTIVE", ...(actor.role === "TEACHER" ? { teacherId: actor.id } : {}) });
  const ids = groups.map((g) => g.id);
  const today = localDateKey(now);
  await finalizeRecent(ids, now, 30);
  if (!ids.length) return { today: { percent: null, present: 0, absent: 0 }, week: { percent: null }, absentStreak: [] };
  const rows = await db.attendance.findMany({
    where: { groupId: { in: ids }, lessonDate: { gte: addDaysToKey(today, -30), lte: today } },
    select: { studentId: true, groupId: true, lessonDate: true, startTime: true, status: true },
    orderBy: [{ lessonDate: "desc" }, { startTime: "desc" }],
  });
  const todayRows = rows.filter((r) => r.lessonDate === today);
  const weekRows = rows.filter((r) => r.lessonDate >= addDaysToKey(today, -6));
  const byPair = new Map<string, typeof rows>();
  for (const r of rows) { const k = `${r.studentId}|${r.groupId}`; byPair.set(k, [...(byPair.get(k) ?? []), r]); }
  const flagged: { studentId: string; groupId: string; run: number }[] = [];
  for (const [, list] of byPair) { const run = absentRun(list); if (run >= 3) flagged.push({ studentId: list[0]!.studentId, groupId: list[0]!.groupId, run }); }
  const users = flagged.length ? await db.user.findMany({ where: { id: { in: flagged.map((f) => f.studentId) }, status: "ACTIVE" }, select: { id: true, fullName: true } }) : [];
  const gname = new Map(groups.map((g) => [g.id, g.name]));
  return {
    today: { percent: attendancePercent(todayRows), present: todayRows.filter((r) => r.status === "PRESENT").length, absent: todayRows.filter((r) => r.status === "ABSENT").length },
    week: { percent: attendancePercent(weekRows) },
    absentStreak: flagged.map((f) => ({ studentId: f.studentId, name: users.find((u) => u.id === f.studentId)?.fullName ?? "", groupName: gname.get(f.groupId) ?? "", run: f.run })).filter((f) => f.name).sort((a, b) => b.run - a.run).slice(0, 10),
  };
}

export { Prisma };
