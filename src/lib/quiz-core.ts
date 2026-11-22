/** Pure quiz logic: scoring, normalization, windows (Tashkent time), deadlines, shuffling, validation, answer-leak-free views. No database. */
import { normalizeAnswer } from "./practice-core";

export const QUESTION_TYPES = ["SINGLE", "MULTIPLE", "TRUE_FALSE", "FILL_BLANK", "AUDIO_SINGLE"] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const SHOW_ANSWERS = ["NEVER", "AFTER_SUBMIT", "AFTER_CLOSE"] as const;
export type ShowAnswers = (typeof SHOW_ANSWERS)[number];
export const LIMITS = { maxQuestions: 100, maxOptions: 8, minOptions: 2, maxPrompt: 2000, maxPoints: 20, maxAccepted: 10, maxTitle: 120, maxAttempts: 10 } as const;

export interface StoredQuestion {
  id: string; order: number; type: QuestionType; prompt: string; options: string[];
  /** SINGLE / TRUE_FALSE / AUDIO_SINGLE: option index (TRUE_FALSE: 0 = first option); MULTIPLE: number[] */
  correct: number | number[] | null; acceptedAnswers: string[]; explanation: string; points: number; audioMaterialId: string | null; shareInChallenges: boolean;
}
/** Student answers: positions in the list THEY saw (after shuffling) for choices, text for FILL_BLANK. */
export type Answer = number | number[] | string | null | undefined;

// ---------------------------------------------------------------- text
/** Removes raw HTML from teacher text; Markdown is rendered later without raw HTML support. */
export function sanitizePrompt(s: string): string { return s.replace(/<[^>]*>/g, "").trim(); }
export const normalizeFill = normalizeAnswer; // case, whitespace, apostrophe variants and punctuation insensitive

// ---------------------------------------------------------------- scoring (all-or-nothing per question)
export function mapPositions(pos: number | number[], order: number[] | undefined, len: number): number[] {
  const list = Array.isArray(pos) ? pos : [pos];
  const out: number[] = [];
  for (const p of list) {
    if (!Number.isInteger(p) || p < 0 || p >= len) return [];
    out.push(order ? (order[p] ?? -1) : p);
  }
  return out;
}
export function isCorrect(q: StoredQuestion, answer: Answer, optionOrder?: number[]): boolean {
  if (answer === null || answer === undefined) return false;
  switch (q.type) {
    case "FILL_BLANK": {
      if (typeof answer !== "string") return false;
      const a = normalizeFill(answer);
      return a !== "" && q.acceptedAnswers.some((x) => normalizeFill(x) === a);
    }
    case "MULTIPLE": {
      if (!Array.isArray(answer) || !Array.isArray(q.correct)) return false;
      const got = mapPositions(answer, optionOrder, q.options.length);
      if (got.length !== answer.length || got.includes(-1)) return false;
      const set = new Set(got), want = new Set(q.correct);
      if (set.size !== got.length) return false; // a repeated position is not a valid answer
      return set.size === want.size && [...want].every((x) => set.has(x)); // exact set
    }
    default: {
      if (typeof answer !== "number" || typeof q.correct !== "number") return false;
      const got = mapPositions(answer, optionOrder, q.options.length);
      return got.length === 1 && got[0] === q.correct;
    }
  }
}
export interface QuestionResult { id: string; correct: boolean; earned: number; max: number }
export function scoreAttempt(questions: StoredQuestion[], answers: Record<string, Answer>, optionOrders: Record<string, number[]>, passMark: number) {
  const per: QuestionResult[] = questions.map((q) => { const ok = isCorrect(q, answers[q.id], optionOrders[q.id]); return { id: q.id, correct: ok, earned: ok ? q.points : 0, max: q.points }; });
  const score = per.reduce((n, r) => n + r.earned, 0), maxScore = per.reduce((n, r) => n + r.max, 0);
  const percent = maxScore ? Math.round((score / maxScore) * 100) : 0;
  return { score, maxScore, percent, passed: percent >= passMark, per };
}

// ---------------------------------------------------------------- shuffling (deterministic from a seed, stored per attempt)
export function seededRng(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = h >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function shuffled<T>(arr: readonly T[], rng: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}
/** Question order + option order per question for ONE attempt. TRUE_FALSE and FILL_BLANK options are never shuffled. */
export function buildOrders(questions: StoredQuestion[], shuffleQuestions: boolean, shuffleOptions: boolean, seed: string) {
  const rng = seededRng(seed);
  const ids = questions.map((q) => q.id);
  const questionOrder = shuffleQuestions ? shuffled(ids, rng) : ids;
  const optionOrders: Record<string, number[]> = {};
  for (const q of questions) {
    const idx = q.options.map((_, i) => i);
    optionOrders[q.id] = shuffleOptions && (q.type === "SINGLE" || q.type === "MULTIPLE" || q.type === "AUDIO_SINGLE") ? shuffled(idx, rng) : idx;
  }
  return { questionOrder, optionOrders };
}

// ---------------------------------------------------------------- windows and deadlines (instants; the teacher types Asia/Tashkent time)
const OFFSET = "+05:00";
/** "2026-11-22T14:30" typed in Tashkent -> instant. Empty -> null. */
export function fromTashkentLocal(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00${OFFSET}` : `${s}:00${OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function toTashkentLocal(d: Date | null | undefined): string {
  if (!d) return "";
  const s = new Date(d.getTime() + 5 * 3600_000).toISOString();
  return s.slice(0, 16);
}
export type WindowState = "upcoming" | "open" | "closed";
export function windowState(q: { opensAt: Date | null; closesAt: Date | null }, now: Date): WindowState {
  if (q.opensAt && now < q.opensAt) return "upcoming";
  if (q.closesAt && now >= q.closesAt) return "closed";
  return "open";
}
/** Time limit, but never later than the closing time. */
export function deadlineFor(start: Date, timeLimitMinutes: number | null, closesAt: Date | null): Date | null {
  const byLimit = timeLimitMinutes ? new Date(start.getTime() + timeLimitMinutes * 60_000) : null;
  if (byLimit && closesAt) return byLimit < closesAt ? byLimit : closesAt;
  return byLimit ?? closesAt;
}
export const SUBMIT_GRACE_MS = 3000; // network latency allowance on submit
export function isLate(deadlineAt: Date | null, now: Date): boolean { return !!deadlineAt && now.getTime() > deadlineAt.getTime() + SUBMIT_GRACE_MS; }
export function isPastDeadline(deadlineAt: Date | null, now: Date): boolean { return !!deadlineAt && now.getTime() >= deadlineAt.getTime(); }

export type StartDecision = { ok: true; attemptNo: number } | { ok: false; code: "notPublished" | "upcoming" | "closed" | "noAttemptsLeft" | "inProgress" };
export function canStart(q: { status: string; attemptsAllowed: number | null; opensAt: Date | null; closesAt: Date | null }, used: number, extra: number, now: Date, hasInProgress = false): StartDecision {
  if (q.status !== "PUBLISHED") return { ok: false, code: "notPublished" };
  const w = windowState(q, now);
  if (w !== "open") return { ok: false, code: w };
  if (hasInProgress) return { ok: false, code: "inProgress" };
  if (q.attemptsAllowed !== null && used >= q.attemptsAllowed + extra) return { ok: false, code: "noAttemptsLeft" };
  return { ok: true, attemptNo: used + 1 };
}
export const attemptsLeft = (allowed: number | null, used: number, extra: number) => (allowed === null ? null : Math.max(0, allowed + extra - used));

/** Answers may be shown: NEVER, right after submit, or only once the quiz has closed (no closing time = never closes = not shown). */
export function mayReveal(show: string, submitted: boolean, q: { closesAt: Date | null }, now: Date): boolean {
  if (!submitted || show === "NEVER") return false;
  if (show === "AFTER_SUBMIT") return true;
  return !!q.closesAt && now >= q.closesAt;
}

// ---------------------------------------------------------------- views that never carry answers
export interface StudentQuestion { id: string; type: QuestionType; prompt: string; options: string[]; points: number; audioMaterialId: string | null; multi: boolean }
/** What a student receives while taking a quiz: no correct answers, no accepted answers, no explanation. Options in this attempt's order. */
export function studentQuestion(q: StoredQuestion, optionOrder: number[] | undefined): StudentQuestion {
  const order = optionOrder && optionOrder.length === q.options.length ? optionOrder : q.options.map((_, i) => i);
  return { id: q.id, type: q.type, prompt: q.prompt, options: q.type === "FILL_BLANK" ? [] : order.map((i) => q.options[i]!), points: q.points, audioMaterialId: q.audioMaterialId, multi: q.type === "MULTIPLE" };
}
/** Review row, built only when mayReveal() is true. */
export function reviewRow(q: StoredQuestion, optionOrder: number[] | undefined, answer: Answer, ok: boolean) {
  const order = optionOrder && optionOrder.length === q.options.length ? optionOrder : q.options.map((_, i) => i);
  const correctPositions = q.correct === null ? [] : (Array.isArray(q.correct) ? q.correct : [q.correct]).map((c) => order.indexOf(c));
  return { ...studentQuestion(q, optionOrder), correct: ok, yourAnswer: answer ?? null, correctPositions, accepted: q.type === "FILL_BLANK" ? q.acceptedAnswers : [], explanation: q.explanation };
}

// ---------------------------------------------------------------- validation (publish needs every question complete)
export type QuestionIssue = "promptRequired" | "optionsRequired" | "optionEmpty" | "correctRequired" | "correctInvalid" | "acceptedRequired" | "audioRequired" | "pointsInvalid" | "shareNotAllowed";
export function validateQuestion(q: Pick<StoredQuestion, "type" | "prompt" | "options" | "correct" | "acceptedAnswers" | "points" | "audioMaterialId" | "shareInChallenges">): QuestionIssue | null {
  if (!sanitizePrompt(q.prompt)) return "promptRequired";
  if (!Number.isInteger(q.points) || q.points < 1 || q.points > LIMITS.maxPoints) return "pointsInvalid";
  if (q.shareInChallenges && q.type !== "SINGLE" && q.type !== "TRUE_FALSE") return "shareNotAllowed";
  if (q.type === "FILL_BLANK") return q.acceptedAnswers.filter((a) => normalizeFill(a)).length ? null : "acceptedRequired";
  if (q.type === "AUDIO_SINGLE" && !q.audioMaterialId) return "audioRequired";
  const need = q.type === "TRUE_FALSE" ? 2 : LIMITS.minOptions;
  if (q.options.length < need || q.options.length > LIMITS.maxOptions) return "optionsRequired";
  if (q.options.some((o) => !o.trim())) return "optionEmpty";
  if (q.type === "MULTIPLE") {
    if (!Array.isArray(q.correct) || q.correct.length === 0) return "correctRequired";
    return q.correct.every((c) => Number.isInteger(c) && c >= 0 && c < q.options.length) && new Set(q.correct).size === q.correct.length ? null : "correctInvalid";
  }
  if (typeof q.correct !== "number") return "correctRequired";
  return Number.isInteger(q.correct) && q.correct >= 0 && q.correct < q.options.length ? null : "correctInvalid";
}
export function parseQuestion(row: { id: string; order: number; type: string; prompt: string; options: string; correct: string; acceptedAnswers: string; explanation: string; points: number; audioMaterialId: string | null; shareInChallenges: boolean }): StoredQuestion {
  const j = <T,>(s: string, d: T): T => { try { return JSON.parse(s) as T; } catch { return d; } };
  return { id: row.id, order: row.order, type: (QUESTION_TYPES as readonly string[]).includes(row.type) ? (row.type as QuestionType) : "SINGLE", prompt: row.prompt, options: j<string[]>(row.options, []), correct: j<number | number[] | null>(row.correct, null), acceptedAnswers: j<string[]>(row.acceptedAnswers, []), explanation: row.explanation, points: row.points, audioMaterialId: row.audioMaterialId, shareInChallenges: row.shareInChallenges };
}

// ---------------------------------------------------------------- statistics
export function questionAccuracy(rows: { id: string; correct: boolean }[][]): Map<string, { right: number; total: number }> {
  const m = new Map<string, { right: number; total: number }>();
  for (const attempt of rows) for (const r of attempt) { const x = m.get(r.id) ?? { right: 0, total: 0 }; x.total++; if (r.correct) x.right++; m.set(r.id, x); }
  return m;
}
