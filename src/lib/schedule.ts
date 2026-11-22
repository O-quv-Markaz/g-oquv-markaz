import { brand } from "@/config/brand";

/**
 * Schedule utilities. Lesson times are wall-clock "HH:mm" in the center timezone (Asia/Tashkent, UTC+5,
 * no DST); everything stored or compared as an instant is UTC. weekday: 0 = Sunday ... 6 = Saturday.
 */
const OFFSET_MS = brand.utcOffsetMinutes * 60_000;
const DAY_MS = 86_400_000;

export interface ScheduleRow { id?: string; weekday: number; startTime: string; endTime: string }
export interface GroupLike {
  id: string;
  name?: string;
  status: string; // PLANNED | ACTIVE | ARCHIVED
  startDate: Date;
  endDate: Date | null;
  teacherId?: string | null;
  room?: string | null;
  schedule: ScheduleRow[];
}
export interface Lesson {
  groupId: string;
  scheduleId?: string;
  dateKey: string; // local "YYYY-MM-DD"
  weekday: number;
  startTime: string;
  endTime: string;
  startsAt: Date; // UTC instants
  endsAt: Date;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function timeToMinutes(t: string): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t);
  if (!m) throw new Error(`Invalid time "${t}"`);
  return Number(m[1]) * 60 + Number(m[2]);
}
export function minutesToTime(min: number): string {
  const m = ((min % 1440) + 1440) % 1440;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
}

/** Center-local calendar date ("YYYY-MM-DD") of an instant. */
export function localDateKey(d: Date): string {
  const s = new Date(d.getTime() + OFFSET_MS);
  return `${s.getUTCFullYear()}-${pad(s.getUTCMonth() + 1)}-${pad(s.getUTCDate())}`;
}
/** Center-local weekday (0 = Sunday) of an instant. */
export function localWeekday(d: Date): number {
  return new Date(d.getTime() + OFFSET_MS).getUTCDay();
}
/** Center-local minutes since midnight of an instant. */
export function localMinutes(d: Date): number {
  const s = new Date(d.getTime() + OFFSET_MS);
  return s.getUTCHours() * 60 + s.getUTCMinutes();
}
export function weekdayOfKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function addDaysToKey(key: string, n: number): string {
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d) + n * DAY_MS);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}
/** UTC instant of a local date + "HH:mm". */
export function localToUtc(dateKey: string, time: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d) + timeToMinutes(time) * 60_000 - OFFSET_MS);
}

function inRange(g: GroupLike, key: string): boolean {
  if (g.status === "ARCHIVED") return false;
  if (key < localDateKey(g.startDate)) return false;
  if (g.endDate && key > localDateKey(g.endDate)) return false;
  return true;
}

/** All lessons of the given groups on one center-local calendar date, sorted by start. */
export function getLessonsForDate(groups: GroupLike[], date: Date | string): Lesson[] {
  const key = typeof date === "string" ? date : localDateKey(date);
  const weekday = weekdayOfKey(key);
  const out: Lesson[] = [];
  for (const g of groups) {
    if (!inRange(g, key)) continue;
    for (const s of g.schedule) {
      if (s.weekday !== weekday) continue;
      out.push({
        groupId: g.id, scheduleId: s.id, dateKey: key, weekday,
        startTime: s.startTime, endTime: s.endTime,
        startsAt: localToUtc(key, s.startTime), endsAt: localToUtc(key, s.endTime),
      });
    }
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** First lesson of a group that starts strictly after `now` (looks `horizonDays` ahead). */
export function getNextLesson(group: GroupLike, now: Date, horizonDays = 21, skipDate?: (dateKey: string) => boolean): Lesson | null {
  const today = localDateKey(now);
  for (let i = 0; i <= horizonDays; i++) {
    if (skipDate?.(addDaysToKey(today, i))) continue;
    const next = getLessonsForDate([group], addDaysToKey(today, i)).find((l) => l.startsAt.getTime() > now.getTime());
    if (next) return next;
  }
  return null;
}

/** Lesson of the group that is running at `now`, if any. */
export function getCurrentLesson(group: GroupLike, now: Date, skipDate?: (dateKey: string) => boolean): Lesson | null {
  if (skipDate?.(localDateKey(now))) return null;
  return getLessonsForDate([group], now).find((l) => l.startsAt <= now && now < l.endsAt) ?? null;
}

export interface ConflictItem {
  groupId: string;
  groupName?: string;
  teacherId?: string | null;
  room?: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
}
export interface Conflict {
  type: "teacher" | "room" | "self";
  weekday: number;
  from: string; // overlap start "HH:mm"
  to: string;   // overlap end
  a: ConflictItem;
  b: ConflictItem;
}

const normRoom = (r?: string | null) => (r ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/**
 * Teacher / room double-booking and overlapping slots inside one group.
 * Slots that merely touch (one ends when the next starts) do not conflict.
 */
export function detectConflicts(items: ConflictItem[]): Conflict[] {
  const out: Conflict[] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!, b = items[j]!;
      if (a.weekday !== b.weekday) continue;
      const start = Math.max(timeToMinutes(a.startTime), timeToMinutes(b.startTime));
      const end = Math.min(timeToMinutes(a.endTime), timeToMinutes(b.endTime));
      if (start >= end) continue;
      const base = { weekday: a.weekday, from: minutesToTime(start), to: minutesToTime(end), a, b };
      if (a.groupId === b.groupId) {
        out.push({ type: "self", ...base });
        continue;
      }
      if (a.teacherId && a.teacherId === b.teacherId) out.push({ type: "teacher", ...base });
      if (normRoom(a.room) && normRoom(a.room) === normRoom(b.room)) out.push({ type: "room", ...base });
    }
  }
  return out;
}

export interface AttendanceWindows {
  checkInOpensMinutesBefore: number;
  checkInClosesMinutesAfter: number;
  checkOutOpensMinutesBefore: number;
  checkOutClosesMinutesAfter: number;
}
export const DEFAULT_WINDOWS: AttendanceWindows = {
  checkInOpensMinutesBefore: 30,
  checkInClosesMinutesAfter: 20,
  checkOutOpensMinutesBefore: 10,
  checkOutClosesMinutesAfter: 20,
};

/** Plain-language preview data: check-in around the start, check-out around the end. */
export function attendanceWindowPreview(startTime: string, endTime: string, w: AttendanceWindows) {
  const s = timeToMinutes(startTime), e = timeToMinutes(endTime);
  return {
    checkInOpens: minutesToTime(s - w.checkInOpensMinutesBefore),
    checkInCloses: minutesToTime(s + w.checkInClosesMinutesAfter),
    checkOutOpens: minutesToTime(e - w.checkOutOpensMinutesBefore),
    checkOutCloses: minutesToTime(e + w.checkOutClosesMinutesAfter),
  };
}

export function splitDuration(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000));
  return { days: Math.floor(t / 86400), hours: Math.floor((t % 86400) / 3600), minutes: Math.floor((t % 3600) / 60), seconds: t % 60 };
}

/** Parse "YYYY-MM-DD" typed by a user as a center-local date at 00:00 (stored as UTC). */
export function dateKeyToUtc(key: string): Date {
  return localToUtc(key, "00:00");
}

export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const; // Monday-first display order
