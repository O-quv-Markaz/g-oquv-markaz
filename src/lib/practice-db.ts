import "server-only";
import { db } from "./db";
import {
  DRILL_MIN_WORDS, DRILL_MODES, DRILL_QUESTIONS, SESSION_CARDS, buildQuestions, checkTyped, dueAtFor, isDue, nextBox, toClient,
  type ClientQuestion, type DrillMode, type Rating, type ServerQuestion,
} from "./practice-core";
import { drillPool, visibleWords, type PoolWord } from "./practice";
import { rateLimit } from "./rate-limit";
import { dayKeyOf, DRILL_RULE, XP_AMOUNTS } from "./xp-core";
import { awardXp } from "./xp";
import type { CurrentUser } from "./session";

type U = Pick<CurrentUser, "id" | "role">;
export type PErr = { ok: false; code: "rateLimited" | "notFound" | "notDue" | "notEnoughWords" | "invalid" | "incomplete" | "done" };

// ---------------------------------------------------------------- flashcards
export interface Card { id: string; word: string; translation: string; example: string; isNew: boolean; box: number }

/** Up to 20 cards: due cards first, then (for decks that include them) new words. deck: due | new | course:<id> | lesson:<id> */
export async function startFlashcards(user: U, locale: string, deck: string, now: Date): Promise<{ ok: true; cards: Card[] } | PErr> {
  if (!rateLimit(`fc-start:${user.id}`, 30, 60_000).ok) return { ok: false, code: "rateLimited" };
  const words = await visibleWords(user, locale);
  const [kind, id] = deck.split(":");
  const scoped: PoolWord[] = kind === "course" ? words.filter((w) => w.courseId === id) : kind === "lesson" ? words.filter((w) => w.lessonId === id) : words;
  if ((kind === "course" || kind === "lesson") && (!id || scoped.length === 0)) return { ok: false, code: "notFound" };
  const states = new Map((await db.cardState.findMany({ where: { userId: user.id, vocabularyItemId: { in: scoped.map((w) => w.id) } } })).map((s) => [s.vocabularyItemId, s]));
  const due = scoped.filter((w) => { const s = states.get(w.id); return s && isDue(s.dueAt, now); }).sort((a, b) => states.get(a.id)!.dueAt.getTime() - states.get(b.id)!.dueAt.getTime());
  // new words: from lessons the student opened first, then the rest, in course order
  const fresh = scoped.filter((w) => !states.has(w.id)).sort((a, b) => Number(b.opened) - Number(a.opened));
  const chosen = deck === "due" ? due : deck === "new" ? fresh : [...due, ...fresh];
  const cards = chosen.slice(0, SESSION_CARDS).map((w) => ({ id: w.id, word: w.word, translation: w.translation, example: w.example, isNew: !states.has(w.id), box: states.get(w.id)?.box ?? 0 }));
  return { ok: true, cards };
}

export interface ReviewResult { ok: true; box: number; dueAt: string; xp: number; level: number; leveledUp: boolean }
/** Rates one card. Rejected unless the card is due or new (a word cannot be farmed by repeating it). */
export async function reviewCard(user: U, vocabularyItemId: string, rating: Rating, locale: string, now: Date): Promise<ReviewResult | PErr> {
  if (!rateLimit(`fc-review:${user.id}`, 90, 60_000).ok) return { ok: false, code: "rateLimited" };
  const word = (await visibleWords(user, locale)).find((w) => w.id === vocabularyItemId); // also proves the student may see this word
  if (!word) return { ok: false, code: "notFound" };
  const state = await db.cardState.findUnique({ where: { userId_vocabularyItemId: { userId: user.id, vocabularyItemId } } });
  if (state && !isDue(state.dueAt, now)) return { ok: false, code: "notDue" };
  const before = state?.box ?? 1;
  const box = nextBox(before, rating);
  const dueAt = dueAtFor(box, now);
  await db.$transaction(async (tx) => {
    await tx.cardState.upsert({
      where: { userId_vocabularyItemId: { userId: user.id, vocabularyItemId } },
      create: { userId: user.id, vocabularyItemId, box, dueAt, reps: 1, lapses: rating === "again" ? 1 : 0, lastReviewedAt: now },
      update: { box, dueAt, reps: { increment: 1 }, lapses: { increment: rating === "again" ? 1 : 0 }, lastReviewedAt: now },
    });
    await tx.reviewLog.create({ data: { userId: user.id, vocabularyItemId, kind: "FLASHCARD", rating, boxBefore: state ? before : 0, boxAfter: box, dayKey: dayKeyOf(now), createdAt: now } });
  });
  // +1 XP per card remembered (daily cap in xp-core); one award per card per day through the dedupe key
  const xp = rating === "good" ? await awardXp(user.id, "FLASHCARD", XP_AMOUNTS.FLASHCARD_PER_CARD, "VocabularyItem", vocabularyItemId, now) : null;
  return { ok: true, box, dueAt: dueAt.toISOString(), xp: xp?.awarded ?? 0, level: xp?.level ?? 0, leveledUp: xp?.leveledUp ?? false };
}

// ---------------------------------------------------------------- drills
export async function startDrill(user: U, locale: string, mode: string): Promise<{ ok: true; sessionId: string; questions: ClientQuestion[] } | PErr> {
  if (!DRILL_MODES.includes(mode as DrillMode)) return { ok: false, code: "invalid" };
  if (!rateLimit(`drill-start:${user.id}`, 20, 60_000).ok) return { ok: false, code: "rateLimited" };
  const pool = drillPool(await visibleWords(user, locale), DRILL_MIN_WORDS);
  const qs = buildQuestions(mode as DrillMode, pool);
  if (qs.length === 0) return { ok: false, code: "notEnoughWords" };
  const s = await db.drillSession.create({ data: { userId: user.id, mode, questions: JSON.stringify(qs), total: qs.length } });
  return { ok: true, sessionId: s.id, questions: qs.map(toClient) };
}

export interface AnswerResult { ok: true; correct: boolean; almost: boolean; correctText: string; example: string }
type Stored = { ok: boolean; almost: boolean; given: string };
/** Checks ONE answer on the server. The right answer is revealed only now. Wrong answers send the card back to box 1. */
export async function answerDrill(user: U, sessionId: string, index: number, answer: string, now: Date): Promise<AnswerResult | PErr> {
  if (!rateLimit(`drill-ans:${user.id}`, 120, 60_000).ok) return { ok: false, code: "rateLimited" };
  const s = await db.drillSession.findFirst({ where: { id: sessionId, userId: user.id } }); // userId in the filter: only your own session
  if (!s) return { ok: false, code: "notFound" };
  if (s.completedAt) return { ok: false, code: "done" };
  const qs = JSON.parse(s.questions) as ServerQuestion[];
  const q = qs[index];
  if (!q || !Number.isInteger(index)) return { ok: false, code: "invalid" };
  const reveal = q.typed ? q.accepted! : q.options.find((o) => o.key === q.correctKey)!.text;
  const answers = JSON.parse(s.answers) as Record<string, Stored>;
  const prior = answers[String(index)];
  if (prior) return { ok: true, correct: prior.ok, almost: prior.almost, correctText: reveal, example: q.example }; // idempotent
  let correct: boolean, almost = false;
  if (q.typed) { const r = checkTyped(answer, q.accepted!); correct = r !== "wrong"; almost = r === "almost"; }
  else correct = answer === q.correctKey;
  answers[String(index)] = { ok: correct, almost, given: q.typed ? answer.slice(0, 80) : (q.options.find((o) => o.key === answer)?.text ?? "") };
  await db.$transaction(async (tx) => {
    await tx.drillSession.update({ where: { id: s.id }, data: { answers: JSON.stringify(answers), correct: { increment: correct ? 1 : 0 } } });
    const state = await tx.cardState.findUnique({ where: { userId_vocabularyItemId: { userId: user.id, vocabularyItemId: q.itemId } } });
    if (!correct) {
      const dueAt = dueAtFor(1, now);
      await tx.cardState.upsert({
        where: { userId_vocabularyItemId: { userId: user.id, vocabularyItemId: q.itemId } },
        create: { userId: user.id, vocabularyItemId: q.itemId, box: 1, dueAt, reps: 1, lapses: 1, lastReviewedAt: now },
        update: { box: 1, dueAt, lapses: { increment: 1 }, reps: { increment: 1 }, lastReviewedAt: now },
      });
    }
    await tx.reviewLog.create({ data: { userId: user.id, vocabularyItemId: q.itemId, kind: "DRILL", rating: correct ? "right" : "wrong", boxBefore: state?.box ?? 0, boxAfter: correct ? (state?.box ?? 0) : 1, dayKey: dayKeyOf(now), createdAt: now } });
  });
  return { ok: true, correct, almost, correctText: reveal, example: q.example };
}

export interface DrillSummary { ok: true; total: number; correct: number; accuracy: number; xp: number; level: number; leveledUp: boolean; qualifies: boolean; mistakes: { word: string; correctText: string; given: string }[] }
/** Finishes a fully answered drill: +10 XP only for >= 10 questions and >= 70% accuracy (once per session, daily cap in xp-core). */
export async function finishDrill(user: U, sessionId: string, now: Date): Promise<DrillSummary | PErr> {
  const s = await db.drillSession.findFirst({ where: { id: sessionId, userId: user.id } });
  if (!s) return { ok: false, code: "notFound" };
  const qs = JSON.parse(s.questions) as ServerQuestion[];
  const answers = JSON.parse(s.answers) as Record<string, Stored>;
  if (Object.keys(answers).length < qs.length) return { ok: false, code: "incomplete" };
  const correct = Object.values(answers).filter((a) => a.ok).length;
  const accuracy = qs.length ? correct / qs.length : 0;
  const qualifies = qs.length >= DRILL_RULE.minQuestions && accuracy >= DRILL_RULE.minAccuracy;
  const words = new Map((await db.vocabularyItem.findMany({ where: { id: { in: qs.map((q) => q.itemId) } }, select: { id: true, word: true } })).map((w) => [w.id, w.word]));
  const mistakes = qs.flatMap((q, i) => (answers[String(i)]?.ok ? [] : [{ word: words.get(q.itemId) ?? "", correctText: q.typed ? q.accepted! : q.options.find((o) => o.key === q.correctKey)!.text, given: answers[String(i)]?.given ?? "" }]));
  const xp = qualifies && !s.completedAt ? await awardXp(user.id, "DRILL", XP_AMOUNTS.DRILL_SESSION, "DrillSession", s.id, now) : null;
  if (!s.completedAt) await db.drillSession.update({ where: { id: s.id }, data: { completedAt: now, correct, xpAwarded: xp?.awarded ?? 0 } });
  return { ok: true, total: qs.length, correct, accuracy: Math.round(accuracy * 100), xp: xp?.awarded ?? s.xpAwarded, level: xp?.level ?? 0, leveledUp: xp?.leveledUp ?? false, qualifies, mistakes };
}
export { DRILL_QUESTIONS };
