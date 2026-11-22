import "server-only";
import { courseWhere } from "./content-access";
import { db } from "./db";
import { countedDays, secondsToday } from "./learn-views";
import { bestStreak, isDue, translationFor, type PoolItem } from "./practice-core";
import { localDateKey } from "./schedule";
import type { CurrentUser } from "./session";

export interface PoolWord extends PoolItem {
  lessonId: string; lessonTitle: string; courseId: string; courseTitle: string; opened: boolean;
}

/** Every word of every PUBLISHED lesson of every course this student may see (with a translation in their language or the other one). */
export async function visibleWords(user: Pick<CurrentUser, "id" | "role">, locale: string): Promise<PoolWord[]> {
  const rows = await db.vocabularyItem.findMany({
    where: { lesson: { status: "PUBLISHED", unit: { course: await courseWhere(user) } } },
    orderBy: [{ lesson: { unit: { order: "asc" } } }, { lesson: { order: "asc" } }, { order: "asc" }],
    select: { id: true, word: true, translationUz: true, translationRu: true, example: true, lesson: { select: { id: true, title: true, unit: { select: { course: { select: { id: true, title: true, level: true } } } }, progress: { where: { studentId: user.id }, select: { id: true } } } } },
  });
  return rows.flatMap((r) => {
    const translation = translationFor(r, locale);
    if (!r.word.trim() || !translation) return [];
    const c = r.lesson.unit.course;
    return [{ id: r.id, word: r.word.trim(), translation, example: r.example, level: c.level, lessonId: r.lesson.id, lessonTitle: r.lesson.title, courseId: c.id, courseTitle: c.title, opened: r.lesson.progress.length > 0 }];
  });
}

/** The pool drills use: words of lessons the student opened or finished; if that is too small, everything they can see. */
export function drillPool(words: PoolWord[], min: number): PoolWord[] {
  const opened = words.filter((w) => w.opened);
  return opened.length >= min ? opened : words;
}

export interface Deck { key: string; title: string; subtitle?: string; due: number; fresh: number; total: number }
export async function deckOverview(user: Pick<CurrentUser, "id" | "role">, locale: string, now: Date) {
  const words = await visibleWords(user, locale);
  const states = new Map((await db.cardState.findMany({ where: { userId: user.id, vocabularyItemId: { in: words.map((w) => w.id) } }, select: { vocabularyItemId: true, dueAt: true } })).map((s) => [s.vocabularyItemId, s.dueAt]));
  const count = (list: PoolWord[]) => {
    let due = 0, fresh = 0;
    for (const w of list) { const d = states.get(w.id); if (!d) fresh++; else if (isDue(d, now)) due++; }
    return { due, fresh, total: list.length };
  };
  type LessonAcc = { title: string; words: PoolWord[] };
  type CourseAcc = { title: string; words: PoolWord[]; lessons: Map<string, LessonAcc> };
  const courses = new Map<string, CourseAcc>();
  for (const w of words) {
    const c: CourseAcc = courses.get(w.courseId) ?? { title: w.courseTitle, words: [], lessons: new Map<string, LessonAcc>() };
    c.words.push(w);
    const l: LessonAcc = c.lessons.get(w.lessonId) ?? { title: w.lessonTitle, words: [] };
    l.words.push(w); c.lessons.set(w.lessonId, l); courses.set(w.courseId, c);
  }
  return {
    all: count(words),
    courses: [...courses.entries()].map(([id, c]) => ({ id, title: c.title, ...count(c.words), lessons: [...c.lessons.entries()].map(([lid, l]) => ({ id: lid, title: l.title, ...count(l.words) })) })),
    poolSize: words.length,
  };
}

/** Words due today (cards whose dueAt has passed). */
export async function dueCount(userId: string, now: Date): Promise<number> {
  return db.cardState.count({ where: { userId, dueAt: { lte: now } } });
}

export async function practiceStats(user: Pick<CurrentUser, "id">, now: Date) {
  const today = localDateKey(now);
  const [due, secs, days] = await Promise.all([dueCount(user.id, now), secondsToday(user.id, now), countedDays(user.id, today)]);
  return { due, minutesToday: Math.floor(secs / 60), bestStreak: bestStreak(days) };
}
