/**
 * XP, levels and week/day boundaries. Pure (no database, no server-only) so it can be unit-tested and
 * imported anywhere. EVERY number that changes how much XP is given lives in this file.
 */
import { addDays } from "./billing-core";
import { localDateKey, localWeekday } from "./schedule";

export type XpSource = "LESSON" | "DAILY_GOAL" | "ATTENDANCE" | "FLASHCARD" | "DRILL" | "QUIZ" | "DUEL" | "HOMEWORK";
// QUIZ and DUEL were added in Step 7B, HOMEWORK in Step 3 (homework).
export const XP_SOURCES: readonly XpSource[] = ["LESSON", "DAILY_GOAL", "ATTENDANCE", "FLASHCARD", "DRILL", "QUIZ", "DUEL", "HOMEWORK"];

export const XP_AMOUNTS = {
  /** once per lesson, ever */
  LESSON: 20,
  /** once per day, when studied minutes first reach the onboarding daily goal */
  DAILY_GOAL: 10,
  /** once per lesson occurrence, only for PRESENT (QR or manual); never ABSENT / EXCUSED / finalization */
  ATTENDANCE: 5,
  /** per card remembered ("Knew it") in a flashcard session */
  FLASHCARD_PER_CARD: 1,
  /** completed drill session */
  DRILL_SESSION: 10,
  /** teacher quiz, first attempt of a quiz only: this plus up to QUIZ_SCALED_MAX scaled by the percent */
  QUIZ_COMPLETE: 10,
  QUIZ_SCALED_MAX: 20,
  /** homework: ONCE per assignment, only when it was submitted on time AND the teacher graded it: this plus up to HOMEWORK_SCALED_MAX scaled by the score.
   *  Reasoning: 10..20 XP, the same size as one lesson (20) and below a quiz (10..30), because a homework takes about as long as a lesson
   *  but is graded by a person, not by a machine; the base rewards finishing, the scaled part rewards quality. */
  HOMEWORK_COMPLETE: 10,
  HOMEWORK_SCALED_MAX: 10,
  /** duels, only for COMPLETED duels */
  DUEL_WIN: 15,
  DUEL_DRAW: 8,
  DUEL_LOSS: 5,
} as const;

/** Max XP per source per Tashkent day. Sources not listed have no daily cap (they are once-only by dedupeKey). */
export const XP_DAILY_CAPS: Partial<Record<XpSource, number>> = {
  FLASHCARD: 40,
  DRILL: 30,
  QUIZ: 60,
  DUEL: 60,
  HOMEWORK: 60,
};
/** Anti-farming: only the first N completed duels against the SAME opponent per day give XP. */
export const DUEL_XP_PER_OPPONENT_PER_DAY = 3;
/** +10 for completing and up to +20 more, scaled by the percent. */
export const quizXp = (percent: number) => XP_AMOUNTS.QUIZ_COMPLETE + Math.round((Math.min(100, Math.max(0, percent)) / 100) * XP_AMOUNTS.QUIZ_SCALED_MAX);
/** +10 for an on-time, graded homework and up to +10 more, scaled by score / maxScore. */
export const homeworkXp = (score: number, maxScore: number) => XP_AMOUNTS.HOMEWORK_COMPLETE + Math.round((maxScore > 0 ? Math.min(1, Math.max(0, score / maxScore)) : 0) * XP_AMOUNTS.HOMEWORK_SCALED_MAX);
export const duelXp = (outcome: "win" | "draw" | "loss") => (outcome === "win" ? XP_AMOUNTS.DUEL_WIN : outcome === "draw" ? XP_AMOUNTS.DUEL_DRAW : XP_AMOUNTS.DUEL_LOSS);

export const DRILL_RULE = { minQuestions: 10, minAccuracy: 0.7 } as const;

// ---------------------------------------------------------------- levels
/** level = floor(sqrt(totalXp / LEVEL_DIVISOR)) + 1 */
export const LEVEL_DIVISOR = 50;
export function levelForXp(totalXp: number): number {
  return Math.floor(Math.sqrt(Math.max(0, totalXp) / LEVEL_DIVISOR)) + 1;
}
/** Total XP at which `level` starts. */
export function xpForLevel(level: number): number {
  const l = Math.max(1, Math.floor(level)) - 1;
  return l * l * LEVEL_DIVISOR;
}
export interface LevelProgress { level: number; totalXp: number; intoLevel: number; levelSize: number; toNext: number; percent: number }
export function levelProgress(totalXp: number): LevelProgress {
  const xp = Math.max(0, Math.floor(totalXp));
  const level = levelForXp(xp);
  const start = xpForLevel(level);
  const next = xpForLevel(level + 1);
  const size = next - start;
  return { level, totalXp: xp, intoLevel: xp - start, levelSize: size, toNext: next - xp, percent: Math.min(100, Math.round(((xp - start) / size) * 100)) };
}

// ---------------------------------------------------------------- amounts, caps and keys
export function clampAward(source: XpSource, amount: number, alreadyToday: number): number {
  const a = Math.max(0, Math.floor(Number.isFinite(amount) ? amount : 0));
  const cap = XP_DAILY_CAPS[source];
  if (cap === undefined) return a;
  return Math.max(0, Math.min(a, cap - alreadyToday));
}
/** Deterministic key: one award per source + entity (+ day for sources that repeat daily). */
export function dedupeKeyFor(source: XpSource, userId: string, entityId: string, dayKey: string): string {
  switch (source) {
    case "DAILY_GOAL": return `${source}:${userId}:${dayKey}`;
    case "LESSON":
    case "QUIZ":
    case "HOMEWORK": return `${source}:${userId}:${entityId}`; // once per assignment, ever
    case "ATTENDANCE": return `${source}:${userId}:${entityId}`; // entityId already holds group+schedule+date
    default: return `${source}:${userId}:${entityId}:${dayKey}`;
  }
}

// ---------------------------------------------------------------- Tashkent day / week / month boundaries
const OFFSET_MS = 5 * 3600_000;
export function dayKeyOf(d: Date): string { return localDateKey(d); }
function startOfLocalDay(key: string): Date { return new Date(`${key}T00:00:00+05:00`); }
/** Monday 00:00 Asia/Tashkent of the week containing `now`, as a UTC instant. */
export function weekStart(now: Date): Date {
  const wd = localWeekday(now); // 0 = Sunday
  const back = wd === 0 ? 6 : wd - 1;
  return startOfLocalDay(addDays(localDateKey(now), -back));
}
export function monthStart(now: Date): Date {
  return startOfLocalDay(`${localDateKey(now).slice(0, 7)}-01`);
}
export type LeaderboardPeriod = "week" | "month" | "all";
export function periodStart(period: LeaderboardPeriod, now: Date): Date | null {
  return period === "week" ? weekStart(now) : period === "month" ? monthStart(now) : null;
}

// ---------------------------------------------------------------- leaderboard ranking
export interface RankInput { userId: string; xp: number; reachedAt: number }
export interface Ranked extends RankInput { rank: number }
/** More XP first; same XP: the one who reached it earlier ranks higher; then id for stability. */
export function rankBoard(rows: RankInput[]): Ranked[] {
  return [...rows]
    .sort((a, b) => b.xp - a.xp || a.reachedAt - b.reachedAt || a.userId.localeCompare(b.userId))
    .map((r, i) => ({ ...r, rank: i + 1 }));
}
/** Full name -> "First name + last initial": "Ali Valiyev" -> "Ali V.". The first word is the first name, the last word gives the initial. */
export function publicName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0]!;
  return `${parts[0]} ${[...parts[parts.length - 1]!][0]!.toUpperCase()}.`;
}
export { OFFSET_MS as TASHKENT_OFFSET_MS };
