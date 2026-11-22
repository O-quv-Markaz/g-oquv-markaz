import { describe, expect, it } from "vitest";
import { DRILL_MIN_WORDS, LEITNER_DAYS, buildQuestions, checkTyped, dueAtFor, isDue, levenshtein, nextBox, pickDistractors, toClient, translationFor, type PoolItem } from "./practice-core";

const pool = (n: number, level: string | null = "A1"): PoolItem[] => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, word: `word${i}x`, translation: `tarjima${i}`, example: "", level: i % 2 ? level : "B1" }));
const seeded = () => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };

describe("Leitner", () => {
  it("schedule is 1, 2, 4, 8, 16 days", () => expect([...LEITNER_DAYS]).toEqual([1, 2, 4, 8, 16]));
  it("didn't know -> box 1, almost -> same, knew it -> next (max 5)", () => {
    expect(nextBox(4, "again")).toBe(1);
    expect(nextBox(3, "almost")).toBe(3);
    expect(nextBox(3, "good")).toBe(4);
    expect(nextBox(5, "good")).toBe(5);
    expect(nextBox(0, "good")).toBe(2);
  });
  it("due dates are Tashkent midnights", () => {
    const now = new Date("2026-11-18T20:30:00Z"); // 19 Nov 01:30 Tashkent
    expect(dueAtFor(1, now).toISOString()).toBe("2026-11-19T19:00:00.000Z"); // 20 Nov 00:00 Tashkent
    expect(dueAtFor(3, now).toISOString()).toBe("2026-11-22T19:00:00.000Z");
    expect(isDue(dueAtFor(1, now), new Date("2026-11-19T19:00:00Z"))).toBe(true);
    expect(isDue(dueAtFor(1, now), new Date("2026-11-19T18:59:00Z"))).toBe(false);
  });
});

describe("typed answers", () => {
  it("ignores case, spacing and punctuation", () => {
    expect(checkTyped("  Good   Morning ", "good morning")).toBe("correct");
    expect(checkTyped("goodmorning!", "good morning")).toBe("correct");
  });
  it("words longer than 5 letters accept one typo (almost), short words do not", () => {
    expect(checkTyped("beautifull", "beautiful")).toBe("almost");
    expect(checkTyped("beutiful", "beautiful")).toBe("almost");
    expect(checkTyped("beutifol", "beautiful")).toBe("wrong");
    expect(checkTyped("cet", "cat")).toBe("wrong");
    expect(checkTyped("apple", "appel")).toBe("wrong");
    expect(checkTyped("", "cat")).toBe("wrong");
  });
  it("levenshtein", () => { expect(levenshtein("kitten", "sitting")).toBe(3); expect(levenshtein("", "ab")).toBe(2); });
});

describe("translations", () => {
  const it1 = { translationUz: "olma", translationRu: "яблоко" };
  it("picks the UI language with fallback to the other", () => {
    expect(translationFor(it1, "ru")).toBe("яблоко");
    expect(translationFor(it1, "uz")).toBe("olma");
    expect(translationFor(it1, "en")).toBe("olma");
    expect(translationFor({ translationUz: "", translationRu: "яблоко" }, "uz")).toBe("яблоко");
    expect(translationFor({ translationUz: "olma", translationRu: " " }, "ru")).toBe("olma");
  });
});

describe("drill questions", () => {
  it("needs at least 4 words", () => expect(buildQuestions("translation", pool(DRILL_MIN_WORDS - 1))).toEqual([]));
  it("distractors: 3 distinct wrong options, same level preferred, never the target", () => {
    const p = pool(12);
    const target = p[1]!;
    const d = pickDistractors(target, p, 3, (x) => x.translation, seeded());
    expect(d).toHaveLength(3);
    expect(d.every((x) => x.id !== target.id)).toBe(true);
    expect(new Set(d.map((x) => x.translation)).size).toBe(3);
    expect(d.every((x) => x.level === target.level)).toBe(true);
  });
  it("10-15 questions, 4 options with exactly one right, from a pool of just 4 words", () => {
    const qs = buildQuestions("translation", pool(4), seeded(), 12);
    expect(qs).toHaveLength(12);
    for (const q of qs) { expect(q.options).toHaveLength(4); expect(q.options.filter((o) => o.key === q.correctKey)).toHaveLength(1); }
  });
  it("the client copy never carries the correct key or accepted text (except what listening must speak)", () => {
    const qs = buildQuestions("translation", pool(8), seeded());
    const c = toClient(qs[0]!, 0) as unknown as Record<string, unknown>;
    expect(JSON.stringify(c)).not.toContain("correctKey");
    expect(c.accepted).toBeUndefined();
    const tq = buildQuestions("type", pool(8), seeded())[0]!;
    expect(JSON.stringify(toClient(tq, 0))).not.toContain(tq.accepted!);
  });
  it("match pairs: rounds of up to 5 pairs sharing shuffled options", () => {
    const qs = buildQuestions("match", pool(8), seeded());
    expect(qs.length).toBeGreaterThanOrEqual(10);
    expect(qs.filter((q) => q.round === 0)).toHaveLength(5);
    const r0 = qs.filter((q) => q.round === 0);
    expect(new Set(r0.map((q) => q.correctKey)).size).toBe(5);
  });
});
