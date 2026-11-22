import {
  addDaysToKey, getLessonsForDate, localDateKey, type AttendanceWindows, type GroupLike, type Lesson,
} from "./schedule";

/**
 * Pure attendance rules. Nothing here reads the clock or the database: every function takes `now`.
 * A lesson occurrence is identified by (groupId, scheduleId, lessonDate).
 */
export type CheckOutPolicy = "REQUIRED" | "FLAG_ONLY";
export type Phase = "upcoming" | "checkin_open" | "in_progress" | "checkout_open" | "finished" | "cancelled";

export const lessonKey = (groupId: string, scheduleId: string | undefined, dateKey: string) => `${groupId}|${scheduleId ?? ""}|${dateKey}`;

export interface LessonWindows { checkInOpensAt: Date; checkInClosesAt: Date; checkOutOpensAt: Date; checkOutClosesAt: Date }

const MIN = 60_000;
/** A window that "closes at 10:20" stays open for the whole of minute 10:20 (inclusive end). */
const END_OF_MINUTE = 59_999;

export function lessonWindows(l: Pick<Lesson, "startsAt" | "endsAt">, w: AttendanceWindows): LessonWindows {
  return {
    checkInOpensAt: new Date(l.startsAt.getTime() - w.checkInOpensMinutesBefore * MIN),
    checkInClosesAt: new Date(l.startsAt.getTime() + w.checkInClosesMinutesAfter * MIN + END_OF_MINUTE),
    checkOutOpensAt: new Date(l.endsAt.getTime() - w.checkOutOpensMinutesBefore * MIN),
    checkOutClosesAt: new Date(l.endsAt.getTime() + w.checkOutClosesMinutesAfter * MIN + END_OF_MINUTE),
  };
}

export const inWindow = (now: Date, from: Date, to: Date) => now.getTime() >= from.getTime() && now.getTime() <= to.getTime();

/** Whole minutes after the lesson start (0 when on time or early). */
export function lateMinutes(startsAt: Date, at: Date): number {
  return Math.max(0, Math.floor((at.getTime() - startsAt.getTime()) / MIN));
}

export interface GroupForAttendance extends GroupLike, AttendanceWindows {
  name: string;
  checkOutPolicy: CheckOutPolicy | string;
}
export interface LessonCtx extends Lesson {
  key: string;
  groupName: string;
  windows: LessonWindows;
  cancelled: boolean;
  checkOutPolicy: CheckOutPolicy;
}

export function toLessonCtx(g: GroupForAttendance, l: Lesson, cancelledKeys: ReadonlySet<string>): LessonCtx {
  const key = lessonKey(g.id, l.scheduleId, l.dateKey);
  return {
    ...l, key, groupName: g.name, windows: lessonWindows(l, g), cancelled: cancelledKeys.has(key),
    checkOutPolicy: g.checkOutPolicy === "FLAG_ONLY" ? "FLAG_ONLY" : "REQUIRED",
  };
}

/** Lessons of the given groups on the dates around `now` (windows can reach into the neighbouring days). Only ACTIVE groups. */
export function lessonsAround(groups: GroupForAttendance[], cancelledKeys: ReadonlySet<string>, now: Date, daysBack = 1, daysAhead = 1): LessonCtx[] {
  const active = groups.filter((g) => g.status === "ACTIVE");
  const today = localDateKey(now);
  const out: LessonCtx[] = [];
  for (let i = -daysBack; i <= daysAhead; i++) {
    for (const l of getLessonsForDate(active, addDaysToKey(today, i))) {
      const g = active.find((x) => x.id === l.groupId)!;
      out.push(toLessonCtx(g, l, cancelledKeys));
    }
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

export function phaseOf(l: Pick<LessonCtx, "cancelled" | "windows">, now: Date): Phase {
  if (l.cancelled) return "cancelled";
  const w = l.windows;
  if (now < w.checkInOpensAt) return "upcoming";
  if (now <= w.checkInClosesAt) return "checkin_open";
  if (now < w.checkOutOpensAt) return "in_progress";
  if (now <= w.checkOutClosesAt) return "checkout_open";
  return "finished";
}

/* --------------------------------- scan resolution --------------------------------- */

export interface RecordState { status: string; checkInAt: Date | null; checkOutAt: Date | null; source: string }
export type ScanAction = "checkin" | "checkout" | "checkout_only";
export interface ScanOption { lesson: LessonCtx; action: ScanAction; lateMinutes: number }

export type ScanDecision =
  | { type: "record"; option: ScanOption }
  | { type: "choose"; options: ScanOption[] }
  | { type: "already"; lesson: LessonCtx; kind: "checkin" | "checkout" | "manual"; at: Date | null }
  | { type: "none" };

type Candidate =
  | { kind: "do"; option: ScanOption }
  | { kind: "already"; lesson: LessonCtx; what: "checkin" | "checkout" | "manual"; at: Date | null }
  | { kind: "checkout_only"; option: ScanOption };

/**
 * Which lesson does a scan belong to? `lessons` must already be limited to the student's ACTIVE enrollments.
 * Order of the rules (1-6 of the spec):
 *   1 checked in, not out, check-out window open      -> check-out
 *   2 check-in window open, no check-in yet           -> PRESENT
 *   3 already checked in / out in this window         -> "already"
 *   5 check-out window open but never checked in      -> check-out time only (lesson stays ABSENT), warning
 *   4 nothing open                                    -> rejected (caller shows the next lesson)
 *   6 several lessons match at once                   -> the student chooses (`choice` = lesson key)
 * Cancelled lessons are ignored. A record set by a teacher (MANUAL) is never changed by a scan.
 */
export function resolveScan(lessons: LessonCtx[], records: ReadonlyMap<string, RecordState>, now: Date, choice?: string | null): ScanDecision {
  const cands: Candidate[] = [];
  for (const lesson of lessons) {
    if (lesson.cancelled) continue;
    const rec = records.get(lesson.key);
    const w = lesson.windows;
    const ciOpen = inWindow(now, w.checkInOpensAt, w.checkInClosesAt);
    const coOpen = inWindow(now, w.checkOutOpensAt, w.checkOutClosesAt);
    if (!ciOpen && !coOpen) continue;
    if (rec?.source === "MANUAL") { cands.push({ kind: "already", lesson, what: "manual", at: rec.checkInAt }); continue; }
    if (rec?.checkInAt && !rec.checkOutAt && coOpen) cands.push({ kind: "do", option: { lesson, action: "checkout", lateMinutes: 0 } });
    else if (ciOpen && !rec?.checkInAt) cands.push({ kind: "do", option: { lesson, action: "checkin", lateMinutes: lateMinutes(lesson.startsAt, now) } });
    else if (ciOpen && rec?.checkInAt) cands.push({ kind: "already", lesson, what: "checkin", at: rec.checkInAt });
    else if (coOpen && rec?.checkOutAt) cands.push({ kind: "already", lesson, what: "checkout", at: rec.checkOutAt });
    else if (coOpen && !rec?.checkInAt) cands.push({ kind: "checkout_only", option: { lesson, action: "checkout_only", lateMinutes: 0 } });
  }

  const pickOne = (list: ScanOption[]): ScanDecision | null => {
    if (!list.length) return null;
    const chosen = choice ? list.find((o) => o.lesson.key === choice) : undefined;
    if (chosen) return { type: "record", option: chosen };
    if (list.length === 1) return { type: "record", option: list[0]! };
    return { type: "choose", options: list };
  };

  const actionable = cands.filter((c): c is Extract<Candidate, { kind: "do" }> => c.kind === "do").map((c) => c.option);
  const first = pickOne(actionable);
  if (first) return first;

  const already = cands.find((c): c is Extract<Candidate, { kind: "already" }> => c.kind === "already");
  if (already) return { type: "already", lesson: already.lesson, kind: already.what, at: already.at };

  const second = pickOne(cands.filter((c): c is Extract<Candidate, { kind: "checkout_only" }> => c.kind === "checkout_only").map((c) => c.option));
  if (second) return second;
  return { type: "none" };
}

/** First non-cancelled lesson that starts after `now`. */
export function nextLessonAfter(lessons: LessonCtx[], now: Date): LessonCtx | null {
  return lessons.filter((l) => !l.cancelled && l.startsAt.getTime() > now.getTime()).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())[0] ?? null;
}

/* ----------------------------------- finalization ----------------------------------- */

export interface EnrolledPeriod { studentId: string; joinedAt: Date; leftAt: Date | null }
export interface FinalRecord { status: string; source: string; checkInAt: Date | null; checkOutAt: Date | null; noCheckOut: boolean }

/**
 * Is the student expected at this lesson? They must have joined before the check-in window closed
 * (so they had a chance to scan) and not have left before the lesson started.
 */
export function isEligible(p: EnrolledPeriod, lesson: Pick<LessonCtx, "startsAt" | "windows">): boolean {
  return p.joinedAt.getTime() <= lesson.windows.checkInClosesAt.getTime() && (p.leftAt === null || p.leftAt.getTime() > lesson.startsAt.getTime());
}

export interface FinalizationPlan {
  /** students with no record after the check-in window closed -> ABSENT, source SYSTEM */
  createAbsent: string[];
  /** PRESENT without check-out after the check-out window closed */
  noCheckOut: { studentId: string; makeAbsent: boolean }[];
}

/**
 * Idempotent: running it again with the updated records yields an empty plan.
 * Never touches MANUAL records or cancelled lessons.
 */
export function planFinalization(lesson: LessonCtx, enrolled: EnrolledPeriod[], records: ReadonlyMap<string, FinalRecord>, now: Date): FinalizationPlan {
  const plan: FinalizationPlan = { createAbsent: [], noCheckOut: [] };
  if (lesson.cancelled) return plan;

  if (now.getTime() > lesson.windows.checkInClosesAt.getTime()) {
    const seen = new Set<string>();
    for (const p of enrolled) {
      if (seen.has(p.studentId) || records.has(p.studentId)) continue;
      if (enrolled.some((q) => q.studentId === p.studentId && isEligible(q, lesson))) { plan.createAbsent.push(p.studentId); seen.add(p.studentId); }
    }
  }
  if (now.getTime() > lesson.windows.checkOutClosesAt.getTime()) {
    for (const [studentId, r] of records) {
      if (r.source === "MANUAL" || r.status !== "PRESENT" || !r.checkInAt || r.checkOutAt || r.noCheckOut) continue;
      plan.noCheckOut.push({ studentId, makeAbsent: lesson.checkOutPolicy === "REQUIRED" });
    }
  }
  return plan;
}

/* ------------------------------------- statistics ------------------------------------- */

export interface ResultRow { status: string; lateMinutes?: number }

/**
 * THE attendance rate, used by the sheet, student pages, group views, dashboards and reports:
 * PRESENT / (PRESENT + ABSENT) as a whole percent. EXCUSED lessons and cancelled / holiday lessons (which have no record) are not in the
 * denominator. null when there is nothing to measure.
 */
export function attendancePercent(rows: { status: string }[]): number | null {
  const present = rows.filter((r) => r.status === "PRESENT").length;
  const absent = rows.filter((r) => r.status === "ABSENT").length;
  return present + absent === 0 ? null : Math.round((present / (present + absent)) * 100);
}

/** Consecutive PRESENT lessons ending with the most recent finished one (rows newest first). EXCUSED is skipped, ABSENT ends it. */
export const attendanceRate = attendancePercent;

export function attendanceStreak(rowsNewestFirst: ResultRow[]): number {
  let n = 0;
  for (const r of rowsNewestFirst) {
    if (r.status === "EXCUSED") continue;
    if (r.status !== "PRESENT") break;
    n++;
  }
  return n;
}

/** Consecutive ABSENT lessons at the start of the list (newest first). */
export function absentRun(rowsNewestFirst: ResultRow[]): number {
  let n = 0;
  for (const r of rowsNewestFirst) {
    if (r.status === "EXCUSED") continue;
    if (r.status !== "ABSENT") break;
    n++;
  }
  return n;
}
