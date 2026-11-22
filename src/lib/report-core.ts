/** Report helpers: date ranges (Asia/Tashkent), aggregations, debt aging. Pure (no database), so they are unit-tested on date boundaries. */
import { attendancePercent } from "./attendance-core";
import { addDays, diffDays } from "./billing-core";
import { addDaysToKey, localDateKey } from "./schedule";

export type ReportKind = "attendance" | "students" | "finance" | "learning";
export const REPORT_KINDS: readonly ReportKind[] = ["attendance", "students", "finance", "learning"];
export const PRESETS = ["thisMonth", "lastMonth", "thisQuarter", "custom"] as const;
export type Preset = (typeof PRESETS)[number];
export type ColType = "text" | "number" | "money" | "percent" | "date" | "datetime";
export type Cell = string | number | Date | null;
export type Row = Record<string, Cell>;
export interface Col { key: string; type?: ColType; personal?: "phone" }
export interface Section { id: string; columns: Col[]; rows: Row[]; chart?: { kind: "bar" | "line" | "pie"; x: string; y: string[] } }
export interface ReportResult { report: ReportKind; from: string; to: string; sections: Section[]; personal: boolean }
export interface ReportFilters { from: string; to: string; groupId?: string; teacherId?: string }

const lastDayOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
const pad = (n: number) => String(n).padStart(2, "0");
/** Date range of a preset in center-local dates; "custom" returns the given range. */
export function presetRange(p: Preset, now: Date, custom?: { from?: string; to?: string }): { from: string; to: string } {
  const today = localDateKey(now);
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  if (p === "thisMonth") return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(lastDayOfMonth(y, m))}` };
  if (p === "lastMonth") { const py = m === 1 ? y - 1 : y, pm = m === 1 ? 12 : m - 1; return { from: `${py}-${pad(pm)}-01`, to: `${py}-${pad(pm)}-${pad(lastDayOfMonth(py, pm))}` }; }
  if (p === "thisQuarter") { const q0 = Math.floor((m - 1) / 3) * 3 + 1, q2 = q0 + 2; return { from: `${y}-${pad(q0)}-01`, to: `${y}-${pad(q2)}-${pad(lastDayOfMonth(y, q2))}` }; }
  return normalizeRange(custom?.from, custom?.to, today);
}
const isKey = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
/** Custom range: invalid / swapped / too long (> 400 days) values are repaired instead of failing. */
export function normalizeRange(from: string | undefined, to: string | undefined, today: string): { from: string; to: string } {
  let f = isKey(from) ? from : `${today.slice(0, 7)}-01`, t = isKey(to) ? to : today;
  if (t < f) [f, t] = [t, f];
  if (diffDays(f, t) > 400) f = addDays(t, -400);
  return { from: f, to: t };
}
/** Instants for a local date range: [from 00:00, to+1 00:00) in Asia/Tashkent. */
export const rangeInstants = (from: string, to: string) => ({ gte: new Date(`${from}T00:00:00+05:00`), lt: new Date(`${addDaysToKey(to, 1)}T00:00:00+05:00`) });
export const monthOfInstant = (d: Date) => localDateKey(d).slice(0, 7);
export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []; let y = Number(from.slice(0, 4)), m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4)), em = Number(to.slice(5, 7));
  while (y < ey || (y === ey && m <= em)) { out.push(`${y}-${pad(m)}`); m++; if (m > 12) { m = 1; y++; } }
  return out;
}
export const percentOf = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 1000) / 10 : null);

// ---------------------------------------------------------------- attendance
export interface AttRec { studentId: string; groupId: string; status: string; lateMinutes: number; lessonDate: string; scheduleId: string }
export function attendanceTally(recs: Pick<AttRec, "status">[]) {
  const present = recs.filter((r) => r.status === "PRESENT").length, absent = recs.filter((r) => r.status === "ABSENT").length, excused = recs.filter((r) => r.status === "EXCUSED").length;
  return { present, absent, excused, total: recs.length, rate: attendancePercent(recs) }; // the one shared rule: present / (present + absent), excused excluded
}
/** Longest run of consecutive ABSENT lessons (records ordered by lesson date and time). Any other status ends the run. */
export function maxAbsentRun(statuses: readonly string[]): number {
  let best = 0, run = 0;
  for (const s of statuses) { run = s === "ABSENT" ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}
export const averageLateness = (recs: Pick<AttRec, "status" | "lateMinutes">[]): number | null => {
  const late = recs.filter((r) => r.status === "PRESENT" && r.lateMinutes > 0);
  return late.length ? Math.round((late.reduce((n, r) => n + r.lateMinutes, 0) / late.length) * 10) / 10 : null;
};

// ---------------------------------------------------------------- finance
export const AGING = ["1-7", "8-30", "31+"] as const;
export type AgingBucket = (typeof AGING)[number];
/** Days overdue -> bucket; 0 or negative (not overdue yet) -> null. */
export const agingBucket = (daysOverdue: number): AgingBucket | null => (daysOverdue <= 0 ? null : daysOverdue <= 7 ? "1-7" : daysOverdue <= 30 ? "8-30" : "31+");
export function agingSummary(invoices: { dueDate: string; outstanding: number; studentId: string }[], today: string) {
  const out: Record<AgingBucket, { amount: number; students: Set<string>; invoices: number }> = { "1-7": { amount: 0, students: new Set(), invoices: 0 }, "8-30": { amount: 0, students: new Set(), invoices: 0 }, "31+": { amount: 0, students: new Set(), invoices: 0 } };
  for (const i of invoices) { const b = agingBucket(diffDays(i.dueDate, today)); if (!b || i.outstanding <= 0) continue; out[b].amount += i.outstanding; out[b].students.add(i.studentId); out[b].invoices++; }
  return AGING.map((b) => ({ bucket: b, amount: out[b].amount, students: out[b].students.size, invoices: out[b].invoices }));
}
/** Collected per local month from payments (a payment belongs to the month it was received in Tashkent time). */
export function sumByMonth(items: { at: Date; amount: number }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const i of items) { const k = monthOfInstant(i.at); m.set(k, (m.get(k) ?? 0) + i.amount); }
  return m;
}
export const countBy = <T,>(items: readonly T[], key: (t: T) => string | null | undefined): Map<string, number> => {
  const m = new Map<string, number>();
  for (const i of items) { const k = key(i); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return m;
};
