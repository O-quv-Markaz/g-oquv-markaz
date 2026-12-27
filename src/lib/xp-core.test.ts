import { describe, expect, it } from "vitest";
import { renderNotification } from "./notifications-core";
import { duelXp, quizXp, XP_AMOUNTS, XP_DAILY_CAPS, clampAward, dedupeKeyFor, levelForXp, levelProgress, monthStart, publicName, rankBoard, weekStart, xpForLevel } from "./xp-core";

describe("levels", () => {
  it("formula floor(sqrt(xp/50))+1", () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(49)).toBe(1);
    expect(levelForXp(50)).toBe(2);
    expect(levelForXp(199)).toBe(2);
    expect(levelForXp(200)).toBe(3);
    expect(levelForXp(-5)).toBe(1);
  });
  it("xp to next level", () => {
    expect(xpForLevel(3)).toBe(200);
    const p = levelProgress(120);
    expect(p).toMatchObject({ level: 2, intoLevel: 70, levelSize: 150, toNext: 80 });
    expect(p.percent).toBe(47);
  });
});

describe("caps and keys", () => {
  it("never negative and respects the daily cap", () => {
    expect(clampAward("LESSON", -4, 0)).toBe(0);
    expect(clampAward("LESSON", 20, 9999)).toBe(20);
    expect(clampAward("FLASHCARD", 10, XP_DAILY_CAPS.FLASHCARD! - 3)).toBe(3);
    expect(clampAward("FLASHCARD", 10, XP_DAILY_CAPS.FLASHCARD!)).toBe(0);
    expect(clampAward("DRILL", 10, 25)).toBe(5);
  });
  it("keys: lesson once ever, daily goal once per day, drills per day+entity", () => {
    expect(dedupeKeyFor("LESSON", "u", "l1", "2026-01-01")).toBe(dedupeKeyFor("LESSON", "u", "l1", "2026-02-02"));
    expect(dedupeKeyFor("DAILY_GOAL", "u", "d", "2026-01-01")).not.toBe(dedupeKeyFor("DAILY_GOAL", "u", "d", "2026-01-02"));
    expect(dedupeKeyFor("DRILL", "u", "s1", "2026-01-01")).not.toBe(dedupeKeyFor("DRILL", "u", "s2", "2026-01-01"));
  });
  it("amounts", () => { expect(XP_AMOUNTS.LESSON).toBe(20); expect(XP_AMOUNTS.DAILY_GOAL).toBe(10); expect(XP_AMOUNTS.ATTENDANCE).toBe(5); });
});

describe("Tashkent boundaries", () => {
  it("week starts Monday 00:00 Tashkent (= Sunday 19:00 UTC)", () => {
    // Wed 2026-11-18 12:00 Tashkent
    expect(weekStart(new Date("2026-11-18T07:00:00Z")).toISOString()).toBe("2026-11-15T19:00:00.000Z");
    // Sunday 23:59 Tashkent still belongs to the old week; Monday 00:00 starts the new one
    expect(weekStart(new Date("2026-11-22T18:59:00Z")).toISOString()).toBe("2026-11-15T19:00:00.000Z");
    expect(weekStart(new Date("2026-11-22T19:00:00Z")).toISOString()).toBe("2026-11-22T19:00:00.000Z");
  });
  it("month starts on the 1st 00:00 Tashkent", () => {
    expect(monthStart(new Date("2026-11-30T20:00:00Z")).toISOString()).toBe("2026-11-30T19:00:00.000Z");
  });
});

describe("ranking", () => {
  it("more XP first; ties go to whoever reached it earlier", () => {
    const r = rankBoard([{ userId: "b", xp: 50, reachedAt: 200 }, { userId: "a", xp: 50, reachedAt: 100 }, { userId: "c", xp: 80, reachedAt: 900 }]);
    expect(r.map((x) => [x.userId, x.rank])).toEqual([["c", 1], ["a", 2], ["b", 3]]);
  });
  it("public name is first name + last initial", () => {
    expect(publicName("Ali Valiyev")).toBe("Ali V.");
    expect(publicName("  Madina  Karimova Qizi ")).toBe("Madina Q.");
    expect(publicName("Ali")).toBe("Ali");
  });
});

describe("notification templates", () => {
  it("renders level-up in every language", () => {
    expect(renderNotification("LEVEL_UP", '{"level":4}', "en").title).toContain("Level 4");
    expect(renderNotification("LEVEL_UP", '{"level":4}', "uz").title).toContain("4-daraja");
    expect(renderNotification("LEVEL_UP", '{"level":4}', "ru").title).toContain("4 уровня");
    expect(renderNotification("LEVEL_UP", "not json", "xx").title).toContain("daraja"); // unknown language falls back to the default (Uzbek)
    expect(renderNotification("NOPE", "{}", "en").title).toBe("NOPE");
  });
});

describe("quiz and duel XP (Step 7B)", () => {
  it("quiz: +10 for completing, up to +20 more by percent, once per quiz ever", () => {
    expect(quizXp(0)).toBe(10); expect(quizXp(50)).toBe(20); expect(quizXp(100)).toBe(30); expect(quizXp(250)).toBe(30);
    expect(dedupeKeyFor("QUIZ", "u", "q1", "2026-01-01")).toBe(dedupeKeyFor("QUIZ", "u", "q1", "2026-02-02"));
  });
  it("quiz and duel daily caps exist", () => { expect(XP_DAILY_CAPS.QUIZ).toBeGreaterThan(0); expect(XP_DAILY_CAPS.DUEL).toBe(60); expect(clampAward("DUEL", 15, 55)).toBe(5); });
  it("duel: win 15, draw 8, loss 5", () => { expect([duelXp("win"), duelXp("draw"), duelXp("loss")]).toEqual([15, 8, 5]); });
});
