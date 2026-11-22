/** Pure duel logic: question set, fairness, 15 s rule, winner, limits, expiry, anti-farming, opponent privacy. No database. */
import { buildQuestions, shuffle, type PoolItem, type Rng, type ServerQuestion } from "./practice-core";
import { DUEL_XP_PER_OPPONENT_PER_DAY } from "./xp-core";
import type { StoredQuestion } from "./quiz-core";

export const DUEL = { questions: 10, secondsPerQuestion: 15, hoursToAccept: 24, maxOpenOutgoing: 5, graceMs: 1000, maxQuizShare: 5 } as const;
export const LIMIT_MS = DUEL.secondsPerQuestion * 1000;

export interface DuelQuestion { id: string; prompt: string; options: { key: string; text: string }[]; correctKey: string; source: "vocab" | "quiz" }
export interface DuelSet { v: 1; questions: DuelQuestion[] }
/** What a player may see while playing: no correct key. */
export type PlayerQuestion = { index: number; prompt: string; options: { key: string; text: string }[] };
export const toPlayerQuestion = (q: DuelQuestion, index: number): PlayerQuestion => ({ index, prompt: q.prompt, options: q.options });

/** Quiz questions flagged "use in duels" (SINGLE / TRUE_FALSE only) as duel questions with opaque option keys. */
export function quizToDuel(q: StoredQuestion, rng: Rng): DuelQuestion | null {
  if ((q.type !== "SINGLE" && q.type !== "TRUE_FALSE") || typeof q.correct !== "number" || q.options.length < 2) return null;
  const opts = q.options.map((text, i) => ({ key: `q${Math.floor(rng() * 1e9).toString(36)}${i}`, text, i }));
  const shown = q.type === "TRUE_FALSE" ? opts : shuffle(opts, rng);
  return { id: q.id, prompt: q.prompt, options: shown.map(({ key, text }) => ({ key, text })), correctKey: opts[q.correct]!.key, source: "quiz" };
}
/**
 * Builds the ONE question set both players get (same questions, same option order). Mix of vocabulary questions and shared quiz questions.
 * Returns null when there is not enough material (fewer than 4 words and fewer than 10 quiz questions).
 */
export function buildDuelSet(vocab: PoolItem[], quizQuestions: StoredQuestion[], rng: Rng = Math.random): DuelSet | null {
  const fromQuiz = shuffle(quizQuestions.map((q) => quizToDuel(q, rng)).filter((x): x is DuelQuestion => !!x), rng);
  const quizPart = vocab.length >= 4 ? fromQuiz.slice(0, DUEL.maxQuizShare) : fromQuiz.slice(0, DUEL.questions);
  let vocabPart: DuelQuestion[] = [];
  const need = DUEL.questions - quizPart.length;
  if (need > 0) {
    if (vocab.length < 4) return null;
    const mode = rng() < 0.5 ? "translation" : "english";
    const qs: ServerQuestion[] = buildQuestions(mode, vocab, rng, DUEL.questions);
    vocabPart = qs.slice(0, need).map((q, i) => ({ id: `v${i}-${q.itemId}`, prompt: q.prompt, options: q.options, correctKey: q.correctKey!, source: "vocab" as const }));
  }
  const all = shuffle([...quizPart, ...vocabPart], rng).slice(0, DUEL.questions);
  return all.length === DUEL.questions ? { v: 1, questions: all } : null;
}
export function parseSet(raw: string): DuelSet { try { const s = JSON.parse(raw) as DuelSet; return s?.questions ? s : { v: 1, questions: [] }; } catch { return { v: 1, questions: [] }; } }

// ---------------------------------------------------------------- 15 s rule
export interface RunAnswer { shownAt: number; answeredAt: number | null; key: string | null; ok: boolean; ms: number }
/** Late = wrong. A small grace covers network latency. Returns the stored result and the time that counts (capped at the limit). */
export function judgeAnswer(shownAt: number, answeredAt: number, key: string | null, correctKey: string): RunAnswer {
  const elapsed = Math.max(0, answeredAt - shownAt);
  const onTime = elapsed <= LIMIT_MS + DUEL.graceMs;
  return { shownAt, answeredAt, key: onTime ? key : null, ok: onTime && key !== null && key === correctKey, ms: Math.min(elapsed, LIMIT_MS) };
}
export const timedOut = (shownAt: number, now: number) => now - shownAt > LIMIT_MS + DUEL.graceMs;
export const remainingMs = (shownAt: number, now: number) => Math.max(0, LIMIT_MS - (now - shownAt));
export function tally(answers: Record<string, RunAnswer>, total = DUEL.questions) {
  const list = Object.values(answers);
  return { answered: list.length, score: list.filter((a) => a.ok).length, totalMs: list.reduce((n, a) => n + a.ms, 0), done: list.length >= total };
}

// ---------------------------------------------------------------- result
export type Outcome = "win" | "draw" | "loss";
export interface RunSummary { playerId: string; score: number; totalMs: number }
/** Higher score wins; equal score: lower total time; still equal: draw. */
export function decide(a: RunSummary, b: RunSummary): { winnerId: string | null; draw: boolean } {
  if (a.score !== b.score) return { winnerId: a.score > b.score ? a.playerId : b.playerId, draw: false };
  if (a.totalMs !== b.totalMs) return { winnerId: a.totalMs < b.totalMs ? a.playerId : b.playerId, draw: false };
  return { winnerId: null, draw: true };
}
export const outcomeFor = (playerId: string, r: { winnerId: string | null; draw: boolean }): Outcome => (r.draw ? "draw" : r.winnerId === playerId ? "win" : "loss");

// ---------------------------------------------------------------- limits, expiry, anti-farming
export type NewChallengeIssue = "self" | "tooManyOpen" | "pairPending" | "disabled" | "notActive" | "notAllowed";
export function checkNewChallenge(i: { challengerId: string; opponentId: string; openOutgoing: number; pairPending: boolean; duelsEnabled: boolean; opponentActive: boolean; opponentAllowed: boolean }): NewChallengeIssue | null {
  if (!i.duelsEnabled) return "disabled";
  if (i.challengerId === i.opponentId) return "self";
  if (!i.opponentActive) return "notActive";
  if (!i.opponentAllowed) return "notAllowed";
  if (i.pairPending) return "pairPending";
  if (i.openOutgoing >= DUEL.maxOpenOutgoing) return "tooManyOpen";
  return null;
}
export const expiresAtFor = (now: Date) => new Date(now.getTime() + DUEL.hoursToAccept * 3600_000);
export const isExpired = (c: { status: string; expiresAt: Date }, now: Date) => c.status === "PENDING" && now >= c.expiresAt;
/** Only the first N completed duels vs the same opponent on the same day give XP. */
export const duelXpAllowed = (earlierXpDuelsToday: number) => earlierXpDuelsToday < DUEL_XP_PER_OPPONENT_PER_DAY;

/** Opponent search: groupmates always; others only when duels across groups are on AND they have not hidden themselves from leaderboards. */
export function opponentVisible(c: { sharedGroup: boolean; leaderboardVisible: boolean }, acrossGroups: boolean): boolean {
  return c.sharedGroup || (acrossGroups && c.leaderboardVisible);
}
export interface H2H { wins: number; losses: number; draws: number }
export function headToHead(rows: { winnerId: string | null; draw: boolean }[], me: string): H2H {
  return rows.reduce<H2H>((h, r) => (r.draw ? { ...h, draws: h.draws + 1 } : r.winnerId === me ? { ...h, wins: h.wins + 1 } : { ...h, losses: h.losses + 1 }), { wins: 0, losses: 0, draws: 0 });
}
