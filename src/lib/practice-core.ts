/** Pure practice logic: Leitner boxes, typo tolerance, distractors, question building. No database. */
import { addDays } from "./billing-core";
import { localDateKey } from "./schedule";

// ---------------------------------------------------------------- Leitner spaced repetition
/** Days until the next review for box 1..5. The ONLY place this schedule is defined. */
export const LEITNER_DAYS = [1, 2, 4, 8, 16] as const;
export const MAX_BOX = LEITNER_DAYS.length;
export type Rating = "again" | "almost" | "good";
export const RATINGS: readonly Rating[] = ["again", "almost", "good"];

/** "Didn't know" -> box 1, "Almost" -> same box, "Knew it" -> next box (max 5). */
export function nextBox(box: number, rating: Rating): number {
  const b = Math.min(MAX_BOX, Math.max(1, Math.floor(box) || 1));
  return rating === "again" ? 1 : rating === "almost" ? b : Math.min(MAX_BOX, b + 1);
}
/** A card becomes due at 00:00 Tashkent of (today + interval days). */
export function dueAtFor(box: number, now: Date): Date {
  const days = LEITNER_DAYS[Math.min(MAX_BOX, Math.max(1, box)) - 1]!;
  return new Date(`${addDays(localDateKey(now), days)}T00:00:00+05:00`);
}
export const isDue = (dueAt: Date, now: Date) => dueAt.getTime() <= now.getTime();
export const SESSION_CARDS = 20;

// ---------------------------------------------------------------- typed answers
export function normalizeAnswer(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(/[’`ʻʼ]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
}
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}
export const TYPO_MIN_LENGTH = 6; // words longer than 5 letters accept one typo
export type TypedResult = "correct" | "almost" | "wrong";
export function checkTyped(answer: string, word: string): TypedResult {
  const a = normalizeAnswer(answer).replace(/ /g, "");
  const w = normalizeAnswer(word).replace(/ /g, "");
  if (!a) return "wrong";
  if (a === w) return "correct";
  return w.length >= TYPO_MIN_LENGTH && levenshtein(a, w) <= 1 ? "almost" : "wrong";
}

// ---------------------------------------------------------------- translations
export type UiLocale = "en" | "uz" | "ru";
export function translationFor(item: { translationUz: string; translationRu: string }, locale: string): string {
  const uz = item.translationUz.trim(), ru = item.translationRu.trim();
  return locale === "ru" ? ru || uz : uz || ru; // Uzbek (also for English UI) or Russian, with fallback to the other
}

// ---------------------------------------------------------------- drills
export type DrillMode = "translation" | "english" | "type" | "listening" | "match";
export const DRILL_MODES: readonly DrillMode[] = ["translation", "english", "type", "listening", "match"];
export const DRILL_MIN_WORDS = 4;
export const DRILL_QUESTIONS = { min: 10, max: 15 } as const;
export const MATCH_ROUND = 5;

export interface PoolItem { id: string; word: string; translation: string; example: string; level: string | null }
export type Rng = () => number;
export function shuffle<T>(arr: readonly T[], rng: Rng = Math.random): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
/** Wrong options for `target`: words of the same level first, then anyone; never the target, never duplicates of its text. */
export function pickDistractors(target: PoolItem, pool: readonly PoolItem[], n: number, text: (p: PoolItem) => string, rng: Rng = Math.random): PoolItem[] {
  const ok = (p: PoolItem) => p.id !== target.id && text(p).toLowerCase() !== text(target).toLowerCase();
  const seen = new Set<string>();
  const unique = (list: PoolItem[]) => list.filter((p) => ok(p) && !seen.has(text(p).toLowerCase()) && (seen.add(text(p).toLowerCase()), true));
  const same = unique(shuffle(pool.filter((p) => p.level === target.level), rng));
  const other = unique(shuffle(pool.filter((p) => p.level !== target.level), rng));
  return [...same, ...other].slice(0, n);
}

export interface ServerQuestion {
  itemId: string;
  mode: DrillMode;
  /** what the student sees / hears */
  prompt: string;
  options: { key: string; text: string }[];
  /** choose-modes: the key of the right option. type mode: unused */
  correctKey: string | null;
  /** type mode: the word to type */
  accepted: string | null;
  /** listening: whether it is answered by typing */
  typed: boolean;
  /** match pairs: round number (5 pairs share one set of options) */
  round: number | null;
  example: string;
}
export interface ClientQuestion { index: number; mode: DrillMode; prompt: string; options: { key: string; text: string }[]; typed: boolean; round: number | null; speak: string | null }

/** Builds the questions for one drill. Needs >= DRILL_MIN_WORDS words. The caller stores the result on the server. */
export function buildQuestions(mode: DrillMode, pool: readonly PoolItem[], rng: Rng = Math.random, count: number = DRILL_QUESTIONS.min): ServerQuestion[] {
  if (pool.length < DRILL_MIN_WORDS) return [];
  const picked = shuffle(pool, rng);
  const want = Math.min(DRILL_QUESTIONS.max, Math.max(DRILL_QUESTIONS.min, count));
  // fewer distinct words than questions: repeat words, shuffled again, so a small pool still gives a full session
  const items: PoolItem[] = [];
  while (items.length < want) items.push(...(items.length ? shuffle(pool, rng) : picked));
  items.length = want;
  let k = 0;
  const key = () => `o${++k}${Math.floor(rng() * 1e6).toString(36)}`;
  if (mode === "match") {
    const out: ServerQuestion[] = [];
    const per = Math.min(MATCH_ROUND, pool.length);
    for (let r = 0; r * per < want; r++) {
      const roundItems = shuffle(pool, rng).slice(0, per);
      const opts = roundItems.map((p) => ({ key: key(), text: p.translation, id: p.id }));
      const shown = shuffle(opts, rng).map(({ key: kk, text }) => ({ key: kk, text }));
      for (const p of roundItems) out.push({ itemId: p.id, mode, prompt: p.word, options: shown, correctKey: opts.find((o) => o.id === p.id)!.key, accepted: null, typed: false, round: r, example: p.example });
    }
    return out;
  }
  return items.map((p) => {
    const text = mode === "translation" ? (x: PoolItem) => x.translation : (x: PoolItem) => x.word;
    const typedMode = mode === "type" || (mode === "listening" && rng() < 0.5);
    if (typedMode) return { itemId: p.id, mode, prompt: mode === "listening" ? "" : p.translation, options: [], correctKey: null, accepted: p.word, typed: true, round: null, example: p.example };
    const wrong = pickDistractors(p, pool, 3, text, rng);
    const right = { key: key(), text: text(p) };
    const options = shuffle([right, ...wrong.map((w) => ({ key: key(), text: text(w) }))], rng);
    return { itemId: p.id, mode, prompt: mode === "translation" ? p.word : mode === "english" ? p.translation : "", options, correctKey: right.key, accepted: null, typed: false, round: null, example: p.example };
  });
}

/** What the browser may see before answering: never the correct key or the accepted text (listening needs the word to speak it). */
export function toClient(q: ServerQuestion, index: number): ClientQuestion {
  return { index, mode: q.mode, prompt: q.prompt, options: q.options, typed: q.typed, round: q.round, speak: q.mode === "listening" ? (q.accepted ?? q.options.find((o) => o.key === q.correctKey)?.text ?? null) : null };
}

// ---------------------------------------------------------------- streak
/** Longest run of consecutive local days in a list of YYYY-MM-DD keys. */
export function bestStreak(days: Iterable<string>): number {
  const sorted = [...new Set(days)].sort();
  let best = 0, run = 0, prev = "";
  for (const d of sorted) { run = prev && addDays(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  return best;
}
