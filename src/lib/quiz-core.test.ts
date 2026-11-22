import { describe, expect, it } from "vitest";
import { buildOrders, canStart, deadlineFor, fromTashkentLocal, isCorrect, isLate, mayReveal, normalizeFill, parseQuestion, reviewRow, sanitizePrompt, scoreAttempt, seededRng, studentQuestion, toTashkentLocal, validateQuestion, windowState, attemptsLeft, type StoredQuestion } from "./quiz-core";

const q = (o: Partial<StoredQuestion> & { id: string; type: StoredQuestion["type"] }): StoredQuestion => ({ order: 0, prompt: "P", options: ["a", "b", "c", "d"], correct: 1, acceptedAnswers: [], explanation: "because", points: 1, audioMaterialId: null, shareInChallenges: false, ...o });

describe("scoring", () => {
  it("SINGLE / TRUE_FALSE / AUDIO_SINGLE are all-or-nothing", () => {
    expect(isCorrect(q({ id: "1", type: "SINGLE" }), 1)).toBe(true);
    expect(isCorrect(q({ id: "1", type: "SINGLE" }), 2)).toBe(false);
    expect(isCorrect(q({ id: "1", type: "TRUE_FALSE", options: ["True", "False"], correct: 0 }), 0)).toBe(true);
    expect(isCorrect(q({ id: "1", type: "AUDIO_SINGLE" }), 1)).toBe(true);
    expect(isCorrect(q({ id: "1", type: "SINGLE" }), null)).toBe(false);
    expect(isCorrect(q({ id: "1", type: "SINGLE" }), 9)).toBe(false);
    expect(isCorrect(q({ id: "1", type: "SINGLE" }), "1")).toBe(false);
  });
  it("MULTIPLE needs the exact set", () => {
    const m = q({ id: "m", type: "MULTIPLE", correct: [0, 2] });
    expect(isCorrect(m, [2, 0])).toBe(true);
    expect(isCorrect(m, [0])).toBe(false);
    expect(isCorrect(m, [0, 1, 2])).toBe(false);
    expect(isCorrect(m, [0, 0, 2])).toBe(false);
    expect(isCorrect(m, [])).toBe(false);
  });
  it("answers are positions in the shuffled list and are mapped back", () => {
    const s = q({ id: "s", type: "SINGLE", correct: 1 }); // original index 1 = "b"
    const order = [3, 1, 0, 2]; // shown as d, b, a, c -> "b" is at position 1
    expect(isCorrect(s, 1, order)).toBe(true);
    expect(isCorrect(s, 0, order)).toBe(false);
    const m = q({ id: "m", type: "MULTIPLE", correct: [0, 3] });
    expect(isCorrect(m, [0, 2], order)).toBe(true); // positions 0 and 2 show d and a
  });
  it("FILL_BLANK ignores case, spacing and apostrophe variants, accepts several answers", () => {
    const f = q({ id: "f", type: "FILL_BLANK", acceptedAnswers: ["don't", "do not"] });
    for (const a of ["Don't", "  DON’T ", "don`t", "do   not", "DO NOT"]) expect(isCorrect(f, a), a).toBe(true);
    expect(isCorrect(f, "dont")).toBe(false);
    expect(isCorrect(f, "")).toBe(false);
    expect(normalizeFill("  Hello,   World! ")).toBe("hello world");
  });
  it("points per question, percent and pass mark", () => {
    const qs = [q({ id: "a", type: "SINGLE", points: 3 }), q({ id: "b", type: "SINGLE", points: 1 })];
    const r = scoreAttempt(qs, { a: 1, b: 0 }, {}, 60);
    expect(r).toMatchObject({ score: 3, maxScore: 4, percent: 75, passed: true });
    expect(scoreAttempt(qs, { a: 0, b: 1 }, {}, 60)).toMatchObject({ score: 1, percent: 25, passed: false });
    expect(scoreAttempt([], {}, {}, 60)).toMatchObject({ percent: 0, passed: false });
  });
});

describe("shuffle determinism", () => {
  const qs = [1, 2, 3, 4, 5, 6].map((n) => q({ id: `q${n}`, type: n === 6 ? "TRUE_FALSE" : "SINGLE" }));
  it("same seed gives the same stored orders, different seeds differ", () => {
    const a = buildOrders(qs, true, true, "attempt-1"), b = buildOrders(qs, true, true, "attempt-1"), c = buildOrders(qs, true, true, "attempt-2");
    expect(a).toEqual(b);
    expect(c.questionOrder).not.toEqual(a.questionOrder);
    expect([...a.questionOrder].sort()).toEqual(qs.map((x) => x.id).sort());
    expect([...a.optionOrders.q1!].sort()).toEqual([0, 1, 2, 3]);
  });
  it("no shuffling keeps the teacher's order; TRUE_FALSE options never move", () => {
    const n = buildOrders(qs, false, false, "x");
    expect(n.questionOrder).toEqual(qs.map((x) => x.id));
    expect(n.optionOrders.q1).toEqual([0, 1, 2, 3]);
    expect(buildOrders(qs, true, true, "y").optionOrders.q6).toEqual([0, 1, 2, 3]);
  });
  it("rng is stable", () => { const r = seededRng("s"), r2 = seededRng("s"); expect([r(), r()]).toEqual([r2(), r2()]); });
});

describe("windows in Tashkent time, deadlines, attempts", () => {
  it("Tashkent local <-> instant", () => {
    expect(fromTashkentLocal("2026-11-22T09:00")!.toISOString()).toBe("2026-11-22T04:00:00.000Z");
    expect(toTashkentLocal(new Date("2026-11-22T04:00:00Z"))).toBe("2026-11-22T09:00");
    expect(fromTashkentLocal("")).toBeNull();
    expect(fromTashkentLocal("nonsense")).toBeNull();
  });
  const w = { opensAt: fromTashkentLocal("2026-11-22T09:00"), closesAt: fromTashkentLocal("2026-11-22T18:00") };
  it("upcoming / open / closed at the exact boundaries", () => {
    expect(windowState(w, new Date("2026-11-22T03:59:59Z"))).toBe("upcoming");
    expect(windowState(w, new Date("2026-11-22T04:00:00Z"))).toBe("open");
    expect(windowState(w, new Date("2026-11-22T12:59:59Z"))).toBe("open");
    expect(windowState(w, new Date("2026-11-22T13:00:00Z"))).toBe("closed");
    expect(windowState({ opensAt: null, closesAt: null }, new Date())).toBe("open");
  });
  it("deadline = start + limit, never after closing", () => {
    const start = new Date("2026-11-22T12:50:00Z");
    expect(deadlineFor(start, 20, w.closesAt)!.toISOString()).toBe("2026-11-22T13:00:00.000Z");
    expect(deadlineFor(start, 5, w.closesAt)!.toISOString()).toBe("2026-11-22T12:55:00.000Z");
    expect(deadlineFor(start, null, null)).toBeNull();
    expect(deadlineFor(start, null, w.closesAt)!.toISOString()).toBe("2026-11-22T13:00:00.000Z");
  });
  it("late submit is detected with a small grace", () => {
    const d = new Date("2026-11-22T13:00:00Z");
    expect(isLate(d, new Date("2026-11-22T13:00:02Z"))).toBe(false);
    expect(isLate(d, new Date("2026-11-22T13:00:04Z"))).toBe(true);
    expect(isLate(null, new Date())).toBe(false);
  });
  it("attempt limits, extra attempts, unlimited, status", () => {
    const open = { status: "PUBLISHED", attemptsAllowed: 2 as number | null, opensAt: null, closesAt: null };
    const now = new Date();
    expect(canStart(open, 1, 0, now)).toEqual({ ok: true, attemptNo: 2 });
    expect(canStart(open, 2, 0, now)).toMatchObject({ ok: false, code: "noAttemptsLeft" });
    expect(canStart(open, 2, 1, now)).toEqual({ ok: true, attemptNo: 3 });
    expect(canStart({ ...open, attemptsAllowed: null }, 50, 0, now).ok).toBe(true);
    expect(canStart({ ...open, status: "DRAFT" }, 0, 0, now)).toMatchObject({ code: "notPublished" });
    expect(canStart(open, 0, 0, now, true)).toMatchObject({ code: "inProgress" });
    expect(canStart({ ...open, closesAt: new Date(now.getTime() - 1) }, 0, 0, now)).toMatchObject({ code: "closed" });
    expect(attemptsLeft(3, 1, 1)).toBe(3);
    expect(attemptsLeft(null, 9, 0)).toBeNull();
  });
});

describe("no answer leakage", () => {
  const f = q({ id: "f", type: "FILL_BLANK", acceptedAnswers: ["secretword"], explanation: "EXPL" });
  const s = q({ id: "s", type: "SINGLE", explanation: "EXPL" });
  it("student-facing question carries no correct / accepted / explanation", () => {
    for (const x of [f, s, q({ id: "m", type: "MULTIPLE", correct: [0, 1] })]) {
      const j = JSON.stringify(studentQuestion(x, [1, 0, 2, 3]));
      expect(j).not.toMatch(/secretword|EXPL|correct|accepted|explanation/);
    }
    expect(studentQuestion(s, [3, 2, 1, 0]).options).toEqual(["d", "c", "b", "a"]);
    expect(studentQuestion(f, undefined).options).toEqual([]);
  });
  it("reveal policy: NEVER / AFTER_SUBMIT / AFTER_CLOSE", () => {
    const closes = new Date("2026-11-22T13:00:00Z");
    expect(mayReveal("NEVER", true, { closesAt: closes }, new Date("2027-01-01"))).toBe(false);
    expect(mayReveal("AFTER_SUBMIT", false, { closesAt: null }, new Date())).toBe(false);
    expect(mayReveal("AFTER_SUBMIT", true, { closesAt: null }, new Date())).toBe(true);
    expect(mayReveal("AFTER_CLOSE", true, { closesAt: closes }, new Date("2026-11-22T12:00:00Z"))).toBe(false);
    expect(mayReveal("AFTER_CLOSE", true, { closesAt: closes }, closes)).toBe(true);
    expect(mayReveal("AFTER_CLOSE", true, { closesAt: null }, new Date())).toBe(false);
  });
  it("review row maps the correct option into the shuffled positions", () => {
    const r = reviewRow(s, [3, 1, 0, 2], 1, true);
    expect(r.correctPositions).toEqual([1]);
    expect(r.explanation).toBe("EXPL");
  });
});

describe("validation", () => {
  const ok = { type: "SINGLE" as const, prompt: "Q?", options: ["a", "b"], correct: 0, acceptedAnswers: [], points: 1, audioMaterialId: null, shareInChallenges: false };
  it("every question needs a correct answer", () => {
    expect(validateQuestion(ok)).toBeNull();
    expect(validateQuestion({ ...ok, correct: null })).toBe("correctRequired");
    expect(validateQuestion({ ...ok, correct: 5 })).toBe("correctInvalid");
    expect(validateQuestion({ ...ok, prompt: " <b></b> " })).toBe("promptRequired");
    expect(validateQuestion({ ...ok, options: ["a", ""] })).toBe("optionEmpty");
    expect(validateQuestion({ ...ok, options: ["a"] })).toBe("optionsRequired");
    expect(validateQuestion({ ...ok, type: "MULTIPLE", correct: [] })).toBe("correctRequired");
    expect(validateQuestion({ ...ok, type: "MULTIPLE", correct: [0, 0] })).toBe("correctInvalid");
    expect(validateQuestion({ ...ok, type: "FILL_BLANK", acceptedAnswers: [" "] })).toBe("acceptedRequired");
    expect(validateQuestion({ ...ok, type: "AUDIO_SINGLE" })).toBe("audioRequired");
    expect(validateQuestion({ ...ok, type: "TRUE_FALSE", options: ["T", "F"], correct: 1 })).toBeNull();
    expect(validateQuestion({ ...ok, points: 0 })).toBe("pointsInvalid");
  });
  it("'use in duels' only for SINGLE and TRUE_FALSE", () => {
    expect(validateQuestion({ ...ok, shareInChallenges: true })).toBeNull();
    expect(validateQuestion({ ...ok, type: "MULTIPLE", correct: [0], shareInChallenges: true })).toBe("shareNotAllowed");
    expect(validateQuestion({ ...ok, type: "AUDIO_SINGLE", audioMaterialId: "x", shareInChallenges: true })).toBe("shareNotAllowed");
  });
  it("prompts lose raw HTML; broken stored JSON does not crash", () => {
    expect(sanitizePrompt("Hi <script>alert(1)</script> **bold**")).toBe("Hi alert(1) **bold**");
    expect(parseQuestion({ id: "x", order: 0, type: "WEIRD", prompt: "p", options: "{bad", correct: "{bad", acceptedAnswers: "", explanation: "", points: 1, audioMaterialId: null, shareInChallenges: false })).toMatchObject({ type: "SINGLE", options: [], correct: null });
  });
});
