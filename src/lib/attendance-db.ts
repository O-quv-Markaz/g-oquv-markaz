import "server-only";
import { Prisma } from "@prisma/client";
import {
  inWindow, lateMinutes, lessonKey, lessonsAround, nextLessonAfter, planFinalization, resolveScan, toLessonCtx,
  type EnrolledPeriod, type FinalRecord, type GroupForAttendance, type LessonCtx, type RecordState, type ScanAction,
} from "./attendance-core";
import { db } from "./db";
import { awardAttendance } from "./xp";
import { holidayLessonKeys } from "./holiday-core";
import { evaluateLocation, type GeoInput } from "./geo";
import { addDaysToKey, getLessonsForDate, localDateKey } from "./schedule";
import type { AttendanceSettings } from "./settings";

/* ------------------------------------ loading ------------------------------------ */

export const GROUP_ATT_SELECT = {
  id: true, name: true, status: true, startDate: true, endDate: true, teacherId: true, room: true,
  checkInOpensMinutesBefore: true, checkInClosesMinutesAfter: true, checkOutOpensMinutesBefore: true, checkOutClosesMinutesAfter: true,
  checkOutPolicy: true,
  schedule: { select: { id: true, weekday: true, startTime: true, endTime: true } },
} satisfies Prisma.GroupSelect;

export type GroupAttRow = Prisma.GroupGetPayload<{ select: typeof GROUP_ATT_SELECT }>;
export type AttGroup = GroupForAttendance & { teacherId: string | null; room: string | null };

export const toAttGroup = (g: GroupAttRow): AttGroup => ({ ...g, schedule: g.schedule });

export async function loadAttGroups(where: Prisma.GroupWhereInput): Promise<AttGroup[]> {
  return (await db.group.findMany({ where, select: GROUP_ATT_SELECT, orderBy: { name: "asc" } })).map(toAttGroup);
}

/**
 * Cancelled lesson occurrences in a date range: key -> reason. Lessons on a holiday are included (reason "HOLIDAY:<name>"), so every
 * place that handles cancelled lessons (windows, scanning, finalization, boards, sheets) treats holidays the same way.
 */
export async function loadCancelled(groupIds: string[], fromKey: string, toKey: string): Promise<Map<string, string>> {
  if (!groupIds.length) return new Map();
  const [rows, holidays] = await Promise.all([
    db.lessonException.findMany({ where: { groupId: { in: groupIds }, type: "CANCELLED", lessonDate: { gte: fromKey, lte: toKey } } }),
    db.holiday.findMany({ where: { startDate: { lte: toKey }, endDate: { gte: fromKey } }, select: { name: true, startDate: true, endDate: true } }),
  ]);
  const map = new Map(rows.map((r) => [lessonKey(r.groupId, r.scheduleId, r.lessonDate), r.reason]));
  if (holidays.length) {
    const groups = await db.group.findMany({ where: { id: { in: groupIds } }, select: { id: true, schedule: { select: { id: true, weekday: true } } } });
    for (const [k, v] of holidayLessonKeys(holidays, groups, fromKey, toKey, lessonKey)) if (!map.has(k)) map.set(k, v);
  }
  return map;
}

export const keyOfAttendance = (a: { groupId: string; scheduleId: string; lessonDate: string }) => lessonKey(a.groupId, a.scheduleId, a.lessonDate);

/* ------------------------------------- scanning ------------------------------------- */

export interface LessonInfo { groupId: string; groupName: string; scheduleId: string; dateKey: string; startTime: string; endTime: string; key: string }
const info = (l: LessonCtx): LessonInfo => ({ groupId: l.groupId, groupName: l.groupName, scheduleId: l.scheduleId ?? "", dateKey: l.dateKey, startTime: l.startTime, endTime: l.endTime, key: l.key });

export type ScanResult =
  | { ok: true; kind: "checkin" | "checkout" | "checkout_only"; at: string; lesson: LessonInfo; lateMinutes: number; warning: null | "location_pending" | "no_checkin" }
  | { ok: true; kind: "already"; what: "checkin" | "checkout" | "manual"; at: string | null; lesson: LessonInfo }
  | { ok: false; code: "no_lesson"; next: (LessonInfo & { startsAt: string }) | null }
  | { ok: false; code: "choose"; options: { lesson: LessonInfo; action: ScanAction }[] }
  | { ok: false; code: "location_outside" | "location_unavailable" | "location_low_accuracy"; distanceMeters: number | null; radiusMeters: number };

/** Next non-cancelled lesson within two weeks, for the "nothing is open right now" message. */
export async function findNextLesson(groups: AttGroup[], now: Date, days = 14): Promise<LessonCtx | null> {
  const today = localDateKey(now);
  const cancelled = new Set((await loadCancelled(groups.map((g) => g.id), today, addDaysToKey(today, days))).keys());
  const active = groups.filter((g) => g.status === "ACTIVE");
  const all: LessonCtx[] = [];
  for (let i = 0; i <= days; i++) for (const l of getLessonsForDate(active, addDaysToKey(today, i))) all.push(toLessonCtx(active.find((g) => g.id === l.groupId)!, l, cancelled));
  return nextLessonAfter(all, now);
}

/**
 * Handles one scan for one student. The student comes from the session (never from the request) and
 * `now` is the server clock. QR validity is checked by the caller.
 */
export async function processScan(
  studentId: string, now: Date, settings: AttendanceSettings,
  input: { geo: GeoInput; choice?: string | null },
): Promise<ScanResult> {
  const enrollments = await db.enrollment.findMany({ where: { studentId, status: "ACTIVE", group: { status: "ACTIVE" } }, select: { groupId: true } });
  const groups = await loadAttGroups({ id: { in: enrollments.map((e) => e.groupId) }, status: "ACTIVE" });
  const today = localDateKey(now);
  const from = addDaysToKey(today, -1), to = addDaysToKey(today, 1);
  const cancelled = new Set((await loadCancelled(groups.map((g) => g.id), from, to)).keys());
  const lessons = lessonsAround(groups, cancelled, now);

  const rows = groups.length ? await db.attendance.findMany({ where: { studentId, groupId: { in: groups.map((g) => g.id) }, lessonDate: { gte: from, lte: to } } }) : [];
  const records = new Map<string, RecordState>(rows.map((r) => [keyOfAttendance(r), { status: r.status, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, source: r.source }]));

  const decision = resolveScan(lessons, records, now, input.choice);
  if (decision.type === "none") {
    const next = await findNextLesson(groups, now);
    return { ok: false, code: "no_lesson", next: next ? { ...info(next), startsAt: next.startsAt.toISOString() } : null };
  }
  if (decision.type === "already") return { ok: true, kind: "already", what: decision.kind, at: decision.at ? decision.at.toISOString() : null, lesson: info(decision.lesson) };
  if (decision.type === "choose") return { ok: false, code: "choose", options: decision.options.map((o) => ({ lesson: info(o.lesson), action: o.action })) };

  const { lesson, action, lateMinutes: late } = decision.option;
  const geo = evaluateLocation(
    { mode: settings.geofenceMode, centerLat: settings.centerLat, centerLng: settings.centerLng, radiusMeters: settings.geofenceRadiusMeters, maxAccuracyMeters: settings.maxGpsAccuracyMeters },
    input.geo,
  );
  if (!geo.accept) {
    return {
      ok: false, code: geo.reason === "outside" ? "location_outside" : geo.reason === "low_accuracy" ? "location_low_accuracy" : "location_unavailable",
      distanceMeters: geo.distanceMeters, radiusMeters: settings.geofenceRadiusMeters,
    };
  }

  const where = { studentId, groupId: lesson.groupId, scheduleId: lesson.scheduleId ?? "", lessonDate: lesson.dateKey };
  const evidence = (side: "In" | "Out") => ({
    [`check${side}LocationStatus`]: geo.status,
    [`check${side}DistanceMeters`]: geo.distanceMeters,
    [`check${side}ReviewStatus`]: geo.reviewStatus,
  });
  const base = { ...where, startTime: lesson.startTime, endTime: lesson.endTime, source: "QR" };
  const warning = geo.reviewStatus === "PENDING" ? "location_pending" : null;

  try {
    if (action === "checkin") {
      // an automatic (SYSTEM) absence with no check-in is upgraded; anything else is created fresh
      const upgraded = await db.attendance.updateMany({
        where: { ...where, source: "SYSTEM", status: "ABSENT", checkInAt: null },
        data: { status: "PRESENT", source: "QR", checkInAt: now, lateMinutes: late, startTime: lesson.startTime, endTime: lesson.endTime, ...evidence("In") },
      });
      if (upgraded.count === 0) await db.attendance.create({ data: { ...base, status: "PRESENT", checkInAt: now, lateMinutes: late, ...evidence("In") } });
      await awardAttendance(studentId, lesson.groupId, lesson.scheduleId ?? "", lesson.dateKey, now); // +5 XP once per lesson occurrence
      return { ok: true, kind: "checkin", at: now.toISOString(), lesson: info(lesson), lateMinutes: late, warning };
    }
    // check-out (with or without a check-in): only fills a still-empty checkOutAt
    const data = { checkOutAt: now, ...evidence("Out") };
    const updated = await db.attendance.updateMany({ where: { ...where, checkOutAt: null }, data });
    if (updated.count === 0) {
      if (action === "checkout") {
        const cur = await db.attendance.findFirst({ where });
        return { ok: true, kind: "already", what: "checkout", at: cur?.checkOutAt ? cur.checkOutAt.toISOString() : null, lesson: info(lesson) };
      }
      await db.attendance.create({ data: { ...base, status: "ABSENT", ...data } }); // checkout_only without any row yet
    }
    return { ok: true, kind: action, at: now.toISOString(), lesson: info(lesson), lateMinutes: 0, warning: action === "checkout_only" ? "no_checkin" : warning };
  } catch (e) {
    // two scans at the same moment: the unique index lets one win; the other just reports "already"
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const cur = await db.attendance.findFirst({ where });
      return { ok: true, kind: "already", what: action === "checkin" ? "checkin" : "checkout", at: (action === "checkin" ? cur?.checkInAt : cur?.checkOutAt)?.toISOString() ?? null, lesson: info(lesson) };
    }
    throw e;
  }
}

/* ----------------------------------- finalization ----------------------------------- */

export interface FinalizeResult { absences: number; noCheckOut: number }

/**
 * Applies the finalization plan for the given lessons. Idempotent and safe to repeat: absences are created
 * with upsert (never overwriting), no-check-out updates only match untouched PRESENT rows, MANUAL rows are skipped.
 */
export async function finalizeLessons(groups: AttGroup[], lessons: LessonCtx[], now: Date): Promise<FinalizeResult> {
  const result: FinalizeResult = { absences: 0, noCheckOut: 0 };
  const due = lessons.filter((l) => !l.cancelled && now.getTime() > l.windows.checkInClosesAt.getTime());
  if (!due.length) return result;
  const groupIds = [...new Set(due.map((l) => l.groupId))];
  const dates = due.map((l) => l.dateKey).sort();

  const [enrolls, rows] = await Promise.all([
    db.enrollment.findMany({ where: { groupId: { in: groupIds }, student: { status: { not: "ARCHIVED" } } }, select: { groupId: true, studentId: true, joinedAt: true, leftAt: true } }),
    db.attendance.findMany({ where: { groupId: { in: groupIds }, lessonDate: { gte: dates[0]!, lte: dates[dates.length - 1]! } } }),
  ]);
  for (const lesson of due) {
    const enrolled: EnrolledPeriod[] = enrolls.filter((e) => e.groupId === lesson.groupId);
    const recs = new Map<string, FinalRecord>(
      rows.filter((r) => r.groupId === lesson.groupId && r.scheduleId === (lesson.scheduleId ?? "") && r.lessonDate === lesson.dateKey)
        .map((r) => [r.studentId, { status: r.status, source: r.source, checkInAt: r.checkInAt, checkOutAt: r.checkOutAt, noCheckOut: r.noCheckOut }]),
    );
    const plan = planFinalization(lesson, enrolled, recs, now);
    for (const studentId of plan.createAbsent) {
      const where = { studentId, groupId: lesson.groupId, scheduleId: lesson.scheduleId ?? "", lessonDate: lesson.dateKey };
      await db.attendance.upsert({
        where: { studentId_groupId_scheduleId_lessonDate: where },
        create: { ...where, startTime: lesson.startTime, endTime: lesson.endTime, status: "ABSENT", source: "SYSTEM" },
        update: {},
      });
      result.absences++;
    }
    for (const n of plan.noCheckOut) {
      const r = await db.attendance.updateMany({
        where: { studentId: n.studentId, groupId: lesson.groupId, scheduleId: lesson.scheduleId ?? "", lessonDate: lesson.dateKey, source: { not: "MANUAL" }, status: "PRESENT", checkOutAt: null, noCheckOut: false },
        data: n.makeAbsent ? { noCheckOut: true, status: "ABSENT" } : { noCheckOut: true },
      });
      result.noCheckOut += r.count;
    }
  }
  return result;
}

const lastRun = new Map<string, number>();
/** Call after anything that changes what finalization would do (cancel, restore, override, timetable edits). */
export function resetFinalizeThrottle() { lastRun.clear(); }

/**
 * Finalizes every lesson of the given groups between two local dates whose windows have passed.
 * Called lazily when attendance data is viewed and by the cron endpoint. `throttle` skips repeated work
 * for the same groups within a few seconds (e.g. the live board polling).
 */
export async function finalizeRange(groupIds: string[], fromKey: string, toKey: string, now: Date, throttle = true): Promise<FinalizeResult> {
  const out: FinalizeResult = { absences: 0, noCheckOut: 0 };
  if (!groupIds.length) return out;
  const tkey = `${[...groupIds].sort().join(",")}|${fromKey}|${toKey}|${Math.floor(now.getTime() / 60_000)}`;
  if (throttle) {
    const t = lastRun.get(tkey);
    if (t && Date.now() - t < 15_000) return out;
    lastRun.set(tkey, Date.now());
    if (lastRun.size > 500) lastRun.clear();
  }
  const groups = await loadAttGroups({ id: { in: groupIds }, status: "ACTIVE" });
  const cancelled = new Set((await loadCancelled(groups.map((g) => g.id), fromKey, toKey)).keys());
  const lessons: LessonCtx[] = [];
  for (let d = fromKey; d <= toKey; d = addDaysToKey(d, 1)) {
    for (const l of getLessonsForDate(groups, d)) lessons.push(toLessonCtx(groups.find((g) => g.id === l.groupId)!, l, cancelled));
  }
  const r = await finalizeLessons(groups, lessons, now);
  out.absences += r.absences; out.noCheckOut += r.noCheckOut;
  return out;
}

/** Convenience: the last `days` days up to today (windows can pass after midnight, so today is always included). */
export function finalizeRecent(groupIds: string[], now: Date, days = 14, throttle = true) {
  const today = localDateKey(now);
  return finalizeRange(groupIds, addDaysToKey(today, -days), today, now, throttle);
}

/** Reads one lesson occurrence's finalization inputs and runs it. Exposed for the spec'd finalizeLesson(...) signature. */
export async function finalizeLesson(groupId: string, scheduleId: string, lessonDate: string, now: Date): Promise<FinalizeResult> {
  const groups = await loadAttGroups({ id: groupId, status: "ACTIVE" });
  const g = groups[0];
  if (!g) return { absences: 0, noCheckOut: 0 };
  const cancelled = new Set((await loadCancelled([groupId], lessonDate, lessonDate)).keys());
  const lessons = getLessonsForDate([g], lessonDate).filter((l) => l.scheduleId === scheduleId).map((l) => toLessonCtx(g, l, cancelled));
  return finalizeLessons(groups, lessons, now);
}

export { inWindow, lateMinutes };
