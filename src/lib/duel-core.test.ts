import { describe, expect, it } from "vitest";
import { DUEL, LIMIT_MS, buildDuelSet, checkNewChallenge, decide, duelXpAllowed, expiresAtFor, headToHead, isExpired, judgeAnswer, opponentVisible, outcomeFor, parseSet, quizToDuel, tally, timedOut, toPlayerQuestion } from "./duel-core";
import type { PoolItem } from "./practice-core";
import type { StoredQuestion } from "./quiz-core";

const seeded = () => { let s = 11; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const vocab: PoolItem[] = Array.from({ length: 12 }, (_, i) => ({ id: `w${i}`, word: `word${i}`, translation: `tarjima${i}`, example: "", level: "A1" }));
const sq = (id: string, type: StoredQuestion["type"], correct: number | number[] | null = 0): StoredQuestion => ({ id, order: 0, type, prompt: `Q ${id}`, options: type === "TRUE_FALSE" ? ["True", "False"] : ["x", "y", "z"], correct, acceptedAnswers: [], explanation: "EXPL", points: 1, audioMaterialId: null, shareInChallenges: true });

describe("question set", () => {
  it("10 questions, each with the correct key among the options", () => {
    const s = buildDuelSet(vocab, [], seeded())!;
    expect(s.questions).toHaveLength(10);
    for (const q of s.questions) expect(q.options.some((o) => o.key === q.correctKey)).toBe(true);
  });
  it("mixes in shared SINGLE / TRUE_FALSE quiz questions, never MULTIPLE / FILL_BLANK / AUDIO_SINGLE", () => {
    const quiz = [sq("a", "SINGLE"), sq("b", "TRUE_FALSE"), sq("c", "MULTIPLE", [0, 1]), sq("d", "FILL_BLANK", null), sq("e", "AUDIO_SINGLE")];
    expect(quizToDuel(quiz[2]!, seeded())).toBeNull(); expect(quizToDuel(quiz[3]!, seeded())).toBeNull(); expect(quizToDuel(quiz[4]!, seeded())).toBeNull();
    const s = buildDuelSet(vocab, quiz, seeded())!;
    const ids = s.questions.filter((q) => q.source === "quiz").map((q) => q.id).sort();
    expect(ids).toEqual(["a", "b"]);
  });
  it("not enough material gives null (under 4 words and under 10 quiz questions)", () => {
    expect(buildDuelSet(vocab.slice(0, 3), [], seeded())).toBeNull();
    expect(buildDuelSet(vocab.slice(0, 3), [sq("a", "SINGLE")], seeded())).toBeNull();
    const ten = Array.from({ length: 10 }, (_, i) => sq(`q${i}`, "SINGLE"));
    expect(buildDuelSet([], ten, seeded())!.questions).toHaveLength(10);
  });
  it("fairness: the stored set is one object, so both players get the same questions and option order", () => {
    const s = buildDuelSet(vocab, [], seeded())!;
    const a = JSON.stringify(s.questions.map((q, i) => ({ ...toPlayerQuestion(q, i) })));
    const b = JSON.stringify(parseSet(JSON.stringify(s)).questions.map((q, i) => ({ ...toPlayerQuestion(q, i) })));
    expect(a).toBe(b);
  });
  it("player payload has no correct key and no quiz explanation", () => {
    const s = buildDuelSet(vocab, [sq("a", "SINGLE")], seeded())!;
    const json = JSON.stringify(s.questions.map(toPlayerQuestion));
    expect(json).not.toMatch(/correctKey|EXPL|source/);
    for (const q of s.questions) expect(json.includes(`"key":"${q.correctKey}"`)).toBe(true); // it IS one of the options, but nothing marks it
  });
});

describe("15 second rule", () => {
  it("on time counts, late is wrong, grace covers latency", () => {
    expect(judgeAnswer(0, 5000, "k", "k")).toMatchObject({ ok: true, ms: 5000 });
    expect(judgeAnswer(0, 5000, "z", "k")).toMatchObject({ ok: false, key: "z" });
    expect(judgeAnswer(0, LIMIT_MS + 900, "k", "k").ok).toBe(true);
    expect(judgeAnswer(0, LIMIT_MS + 1100, "k", "k")).toMatchObject({ ok: false, key: null, ms: LIMIT_MS });
    expect(judgeAnswer(0, 500, null, "k").ok).toBe(false);
    expect(judgeAnswer(1000, 900, "k", "k").ms).toBe(0);
    expect(timedOut(0, LIMIT_MS)).toBe(false); expect(timedOut(0, LIMIT_MS + 1001)).toBe(true);
  });
  it("tally sums score and time", () => {
    const t = tally({ 0: { shownAt: 0, answeredAt: 1, key: "a", ok: true, ms: 1000 }, 1: { shownAt: 0, answeredAt: 1, key: "b", ok: false, ms: 15000 } });
    expect(t).toEqual({ answered: 2, score: 1, totalMs: 16000, done: false });
  });
});

describe("winner and tie logic", () => {
  it("higher score wins; equal score: lower time; equal both: draw", () => {
    expect(decide({ playerId: "a", score: 7, totalMs: 90000 }, { playerId: "b", score: 6, totalMs: 10000 })).toEqual({ winnerId: "a", draw: false });
    expect(decide({ playerId: "a", score: 6, totalMs: 90000 }, { playerId: "b", score: 6, totalMs: 80000 })).toEqual({ winnerId: "b", draw: false });
    expect(decide({ playerId: "a", score: 6, totalMs: 80000 }, { playerId: "b", score: 6, totalMs: 80000 })).toEqual({ winnerId: null, draw: true });
    expect(outcomeFor("a", { winnerId: "a", draw: false })).toBe("win"); expect(outcomeFor("b", { winnerId: "a", draw: false })).toBe("loss"); expect(outcomeFor("b", { winnerId: null, draw: true })).toBe("draw");
  });
  it("head to head", () => { expect(headToHead([{ winnerId: "me", draw: false }, { winnerId: "x", draw: false }, { winnerId: null, draw: true }, { winnerId: "me", draw: false }], "me")).toEqual({ wins: 2, losses: 1, draws: 1 }); });
});

describe("limits, expiry, anti-farming, privacy", () => {
  const ok = { challengerId: "a", opponentId: "b", openOutgoing: 0, pairPending: false, duelsEnabled: true, opponentActive: true, opponentAllowed: true };
  it("challenge rules", () => {
    expect(checkNewChallenge(ok)).toBeNull();
    expect(checkNewChallenge({ ...ok, opponentId: "a" })).toBe("self");
    expect(checkNewChallenge({ ...ok, openOutgoing: DUEL.maxOpenOutgoing - 1 })).toBeNull();
    expect(checkNewChallenge({ ...ok, openOutgoing: DUEL.maxOpenOutgoing })).toBe("tooManyOpen");
    expect(checkNewChallenge({ ...ok, pairPending: true })).toBe("pairPending");
    expect(checkNewChallenge({ ...ok, duelsEnabled: false })).toBe("disabled");
    expect(checkNewChallenge({ ...ok, opponentActive: false })).toBe("notActive");
    expect(checkNewChallenge({ ...ok, opponentAllowed: false })).toBe("notAllowed");
  });
  it("expires after 24 hours", () => {
    const now = new Date("2026-11-22T10:00:00Z"), exp = expiresAtFor(now);
    expect(exp.toISOString()).toBe("2026-11-23T10:00:00.000Z");
    expect(isExpired({ status: "PENDING", expiresAt: exp }, new Date("2026-11-23T09:59:59Z"))).toBe(false);
    expect(isExpired({ status: "PENDING", expiresAt: exp }, exp)).toBe(true);
    expect(isExpired({ status: "COMPLETED", expiresAt: exp }, exp)).toBe(false);
  });
  it("only the first 3 duels vs the same opponent per day give XP", () => { expect([0, 1, 2, 3, 4].map(duelXpAllowed)).toEqual([true, true, true, false, false]); });
  it("opponent search privacy", () => {
    expect(opponentVisible({ sharedGroup: true, leaderboardVisible: false }, false)).toBe(true);
    expect(opponentVisible({ sharedGroup: false, leaderboardVisible: true }, true)).toBe(true);
    expect(opponentVisible({ sharedGroup: false, leaderboardVisible: false }, true)).toBe(false);
    expect(opponentVisible({ sharedGroup: false, leaderboardVisible: true }, false)).toBe(false);
  });
});
