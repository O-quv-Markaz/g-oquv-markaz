/**
 * Teacher payroll rules. Pure (no database); every function takes its inputs, including `now`. Money = whole UZS, percentages = basis points
 * (1 % = 100 bps), all dates are Asia/Tashkent local dates ("YYYY-MM-DD") or months ("YYYY-MM").
 */
import { addDays, isYmd } from "./billing-core";
import { addDaysToKey, getLessonsForDate, localDateKey, type GroupLike } from "./schedule";

export interface PayConfig { effectiveFrom: string; fixedAmount: number | null; percentBps: number | null; perLessonRate: number | null }
export const MAX_BPS = 10_000;
export const STATEMENT_STATUSES = ["DRAFT", "APPROVED", "PAID"] as const;
export type StatementStatus = (typeof STATEMENT_STATUSES)[number];

// ---------------------------------------------------------------- months
export const isMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function monthRange(month: string): { first: string; last: string } {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  return { first: `${month}-01`, last: `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}` };
}
export const monthOfDate = (d: string) => d.slice(0, 7);
export function previousMonth(now: Date): string {
  const k = localDateKey(now); const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}
/** Instants [start of the month, start of the next month) in Asia/Tashkent: a payment at 01:00 on the 1st belongs to the new month. */
export function monthInstants(month: string): { gte: Date; lt: Date } {
  const { first, last } = monthRange(month);
  return { gte: new Date(`${first}T00:00:00+05:00`), lt: new Date(`${addDays(last, 1)}T00:00:00+05:00`) };
}

// ---------------------------------------------------------------- percent <-> basis points
/** "12.5" -> 1250. Returns null for anything that is not a percentage between 0 and 100 with at most 2 decimals. */
export function percentToBps(input: string | number): number | null {
  const s = String(input).trim().replace(",", ".");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const bps = Math.round(Number(s) * 100);
  return bps >= 0 && bps <= MAX_BPS ? bps : null;
}
export const bpsToPercent = (bps: number) => bps / 100;
export const formatBps = (bps: number) => `${Number.isInteger(bps / 100) ? bps / 100 : (bps / 100).toFixed(2).replace(/0+$/, "")}%`;
/** round-half-up(base * bps / 10000) in pure integer arithmetic. */
export const percentOfBps = (base: number, bps: number) => Math.floor((Math.max(0, base) * Math.max(0, bps) + 5000) / 10000);

// ---------------------------------------------------------------- pay configuration
/** The configuration in force at the END of the payroll month (latest effectiveFrom on or before the last day), or null. */
export function configInForce(configs: readonly PayConfig[], month: string): PayConfig | null {
  const end = monthRange(month).last;
  return [...configs].filter((c) => c.effectiveFrom <= end).sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0] ?? null;
}
export function validateConfig(c: { effectiveFrom: string; fixedAmount: number | null; percentBps: number | null; perLessonRate: number | null }): "dateInvalid" | "nothingSet" | "amountInvalid" | "percentInvalid" | null {
  if (!isYmd(c.effectiveFrom)) return "dateInvalid";
  if (c.fixedAmount === null && c.percentBps === null && c.perLessonRate === null) return "nothingSet";
  const bad = (n: number | null) => n !== null && (!Number.isInteger(n) || n < 0 || n > 1_000_000_000);
  if (bad(c.fixedAmount) || bad(c.perLessonRate)) return "amountInvalid";
  if (c.percentBps !== null && (!Number.isInteger(c.percentBps) || c.percentBps < 0 || c.percentBps > MAX_BPS)) return "percentInvalid";
  return null;
}

// ---------------------------------------------------------------- lessons held
export interface LessonGroup extends GroupLike { name: string }
/**
 * Scheduled lesson occurrences in the month that are in the past (already ended at `now`), not cancelled and not on a holiday.
 * `isExcluded(groupId, scheduleId, date)` is true for cancelled lessons and holiday lessons (the attendance code treats both alike).
 */
export function countLessons(groups: readonly LessonGroup[], month: string, now: Date, isExcluded: (groupId: string, scheduleId: string | undefined, date: string) => boolean): { groupId: string; name: string; count: number }[] {
  const { first, last } = monthRange(month);
  return groups.map((g) => {
    let count = 0;
    // archived groups keep their history: count their past lessons as if active
    const like: GroupLike = { ...g, status: "ACTIVE" };
    for (let d = first; d <= last; d = addDaysToKey(d, 1)) {
      for (const l of getLessonsForDate([like], d)) if (l.endsAt.getTime() <= now.getTime() && !isExcluded(g.id, l.scheduleId, d)) count++;
    }
    return { groupId: g.id, name: g.name, count };
  });
}

// ---------------------------------------------------------------- the statement
export interface GroupLine { groupId: string; name: string; collected: number; lessons: number }
export interface Computed {
  fixedAmount: number; collectedBase: number; percentBps: number; percentAmount: number; lessonsCount: number; perLessonRate: number; lessonsAmount: number;
  adjustmentsTotal: number; rawTotal: number; total: number; negative: boolean; lines: GroupLine[];
}
/**
 * fixed (once) + percent of the fees collected from the teacher's groups (round half up) + lessons x rate + adjustments.
 * The total is never below zero: a negative sum is clamped to 0 and flagged.
 */
export function computeStatement(i: { config: Pick<PayConfig, "fixedAmount" | "percentBps" | "perLessonRate"> | null; collected: { groupId: string; name: string; amount: number }[]; lessons: { groupId: string; name: string; count: number }[]; adjustments: number[] }): Computed {
  const c = i.config ?? { fixedAmount: null, percentBps: null, perLessonRate: null };
  const fixedAmount = c.fixedAmount ?? 0, percentBps = c.percentBps ?? 0, perLessonRate = c.perLessonRate ?? 0;
  const collectedBase = i.collected.reduce((n, g) => n + g.amount, 0);
  const lessonsCount = i.lessons.reduce((n, g) => n + g.count, 0);
  const percentAmount = percentOfBps(collectedBase, percentBps);
  const lessonsAmount = lessonsCount * perLessonRate;
  const adjustmentsTotal = i.adjustments.reduce((n, a) => n + a, 0);
  const rawTotal = fixedAmount + percentAmount + lessonsAmount + adjustmentsTotal;
  const ids = [...new Set([...i.collected.map((g) => g.groupId), ...i.lessons.map((g) => g.groupId)])];
  const lines = ids.map((id) => ({ groupId: id, name: i.collected.find((g) => g.groupId === id)?.name ?? i.lessons.find((g) => g.groupId === id)?.name ?? "", collected: i.collected.find((g) => g.groupId === id)?.amount ?? 0, lessons: i.lessons.find((g) => g.groupId === id)?.count ?? 0 })).sort((a, b) => a.name.localeCompare(b.name));
  return { fixedAmount, collectedBase, percentBps, percentAmount, lessonsCount, perLessonRate, lessonsAmount, adjustmentsTotal, rawTotal, total: Math.max(0, rawTotal), negative: rawTotal < 0, lines };
}
/** Recomputes the total after adjustments change (the components stay frozen as stored). */
export function totalFrom(s: { fixedAmount: number; percentAmount: number; lessonsAmount: number }, adjustmentsTotal: number) {
  const raw = s.fixedAmount + s.percentAmount + s.lessonsAmount + adjustmentsTotal;
  return { rawTotal: raw, total: Math.max(0, raw), negative: raw < 0 };
}

// ---------------------------------------------------------------- status transitions
export type PayrollAction = "recalculate" | "adjust" | "approve" | "unapprove" | "pay" | "voidPayout";
const ALLOWED: Record<PayrollAction, StatementStatus> = { recalculate: "DRAFT", adjust: "DRAFT", approve: "DRAFT", unapprove: "APPROVED", pay: "APPROVED", voidPayout: "PAID" };
export const canDo = (status: string, action: PayrollAction) => ALLOWED[action] === status;
export const NEXT_STATUS: Partial<Record<PayrollAction, StatementStatus>> = { approve: "APPROVED", unapprove: "DRAFT", pay: "PAID", voidPayout: "APPROVED" };
/** A teacher sees only their own statements, and only once they are approved or paid (never drafts). */
export const teacherMaySee = (status: string) => status === "APPROVED" || status === "PAID";

// ---------------------------------------------------------------- expenses
export const EXPENSE_METHODS = ["CASH", "CARD", "BANK_TRANSFER", "OTHER"] as const;
export type ExpenseIssue = "amountInvalid" | "dateInvalid" | "dateFuture" | "methodInvalid" | "categoryRequired";
export function validateExpense(e: { amount: number; date: string; method: string; categoryId: string }, today: string): ExpenseIssue | null {
  if (!Number.isInteger(e.amount) || e.amount <= 0 || e.amount > 100_000_000_000) return "amountInvalid";
  if (!isYmd(e.date)) return "dateInvalid";
  if (e.date > today) return "dateFuture";
  if (!(EXPENSE_METHODS as readonly string[]).includes(e.method)) return "methodInvalid";
  if (!e.categoryId) return "categoryRequired";
  return null;
}
