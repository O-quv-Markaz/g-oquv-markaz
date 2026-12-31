import { describe, expect, it } from "vitest";
import {
  applyScore, blankOut, boardFinished, buildBoard, cellValue, checkTeams, competitionTotals, jeopardyAnswer, newRace, newTug, pickQueue, placePoints,
  questionsFromWords, raceAdvance, raceStandings, rankTeams, removeItem, sliceAt, spinWheel, splitRandom, tugPercent, tugPull, wheelAngle, type PickQuestion,
} from "./game-core";

const seq = (...n: number[]) => { let i = 0; return () => n[i++ % n.length]!; };
const q = (id: string, categoryId: string, points: number, level = "BEGINNER", difficulty = 1): PickQuestion => ({ id, categoryId, level, points, difficulty });

describe("score calculation", () => {
  it("adds, subtracts and never goes below 0 by default", () => {
    expect(applyScore(100, 200)).toBe(300);
    expect(applyScore(100, -300)).toBe(0);
    expect(applyScore(100, -300, { allowNegative: true })).toBe(-200);
  });
  it("competition total = start score + every game", () => {
    const t = competitionTotals([{ id: "a", startScore: 10 }, { id: "b", startScore: 0 }], [{ teamId: "a", score: 100 }, { teamId: "b", score: 70 }, { teamId: "a", score: 50 }]);
    expect(t).toEqual([{ id: "a", score: 160 }, { id: "b", score: 70 }]);
  });
  it("place points", () => { expect([1, 2, 3, 9].map(placePoints)).toEqual([100, 70, 50, 10]); });
});

describe("winner determination", () => {
  it("ranks, shares a place on a tie and marks winners", () => {
    const r = rankTeams([{ id: "a", score: 50 }, { id: "b", score: 80 }, { id: "c", score: 80 }, { id: "d", score: 10 }]);
    expect(r.map((x) => [x.id, x.rank, x.isWinner])).toEqual([["b", 1, true], ["c", 1, true], ["a", 3, false], ["d", 4, false]]);
  });
  it("nobody wins with zero points", () => { expect(rankTeams([{ id: "a", score: 0 }, { id: "b", score: 0 }]).some((x) => x.isWinner)).toBe(false); });
});

describe("teams", () => {
  it("one student in one team only", () => {
    expect(checkTeams([{ name: "A", studentIds: ["1", "2"] }, { name: "B", studentIds: ["2"] }])).toBe("duplicateStudent");
    expect(checkTeams([{ name: "A", studentIds: ["1"] }, { name: "a", studentIds: ["2"] }])).toBe("duplicateName");
    expect(checkTeams([{ name: "A", studentIds: ["1"] }])).toBe("tooFewTeams");
    expect(checkTeams([{ name: "A", studentIds: ["1"] }, { name: "B", studentIds: ["2"] }])).toBeNull();
  });
  it("random split is even and loses nobody", () => {
    const ids = Array.from({ length: 11 }, (_, i) => `s${i}`);
    const teams = splitRandom(ids, 3);
    expect(teams.map((t) => t.length).sort()).toEqual([3, 4, 4]);
    expect(teams.flat().sort()).toEqual([...ids].sort());
  });
});

describe("question selection", () => {
  const bank = [q("1", "g", 100), q("2", "g", 100, "ELEMENTARY"), q("3", "v", 100), q("4", "g", 200), q("5", "v", 200)];
  it("takes only the competition level and fills every cell exactly", () => {
    const r = buildBoard(bank, { level: "BEGINNER", categoryIds: ["g", "v"], rows: 2 }, seq(0));
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.board[0]!.cells.map((c) => c.questionId)).toEqual(["1", "4"]); expect(r.board[1]!.cells.map((c) => c.questionId)).toEqual(["3", "5"]); }
  });
  it("reports what is missing", () => {
    const r = buildBoard(bank, { level: "ELEMENTARY", categoryIds: ["g", "v"], rows: 1 });
    expect(r).toMatchObject({ ok: false, code: "notEnoughQuestions" });
    expect(buildBoard(bank, { level: "BEGINNER", categoryIds: ["g"] })).toMatchObject({ ok: false, code: "notEnoughCategories" });
  });
  it("puts one bonus cell and never repeats a question", () => {
    const r = buildBoard(bank, { level: "BEGINNER", categoryIds: ["g", "v"], rows: 2, bonus: true });
    if (!r.ok) throw new Error("board");
    const cells = r.board.flatMap((c) => c.cells);
    expect(cells.filter((c) => c.bonus)).toHaveLength(1);
    expect(new Set(cells.map((c) => c.questionId)).size).toBe(cells.length);
  });
  it("queue is distinct and level-filtered", () => {
    const qs = pickQueue(bank, { level: "BEGINNER", count: 10 });
    expect(qs.map((x) => x.id).sort()).toEqual(["1", "3", "4", "5"]);
  });
});

describe("jeopardy", () => {
  const board = [{ categoryId: "g", cells: [{ questionId: "1", points: 100, used: false, bonus: true }, { questionId: "2", points: 200, used: false, bonus: false }] }];
  it("correct adds (bonus doubles), cell closes, a closed cell does nothing, penalty is optional", () => {
    expect(cellValue(board[0]!.cells[0]!)).toBe(200);
    const s1 = jeopardyAnswer({ board, scores: {} }, 0, 0, "a", true, false);
    expect(s1.scores.a).toBe(200);
    expect(jeopardyAnswer(s1, 0, 0, "a", true, false)).toBe(s1);
    const s2 = jeopardyAnswer(s1, 0, 1, "a", false, true);
    expect(s2.scores.a).toBe(0);
    expect(boardFinished(s2.board)).toBe(true);
    expect(jeopardyAnswer({ board, scores: { a: 50 } }, 0, 1, "a", false, false).scores.a).toBe(50);
  });
});

describe("tug of war", () => {
  it("the marker moves and the line wins", () => {
    let s = newTug(3, 10);
    s = tugPull(s, "A"); expect(tugPercent(s)).toBeCloseTo(33.33, 1);
    s = tugPull(s, "A"); s = tugPull(s, "A");
    expect(s).toMatchObject({ finished: true, winner: "A" });
    expect(tugPull(s, "B")).toBe(s);
  });
  it("after the last question the nearer team wins, the centre is a tie", () => {
    expect(tugPull(tugPull(newTug(5, 2), "B"), null)).toMatchObject({ finished: true, winner: "B" });
    expect(tugPull(tugPull(newTug(5, 2), "B"), "A")).toMatchObject({ finished: true, winner: null });
  });
});

describe("race", () => {
  it("harder question = more distance, places by crossing order then distance", () => {
    let s = newRace(["a", "b", "c"], 5);
    s = raceAdvance(s, "a", 3); s = raceAdvance(s, "b", 1); s = raceAdvance(s, "a", 3);
    expect(s.order).toEqual(["a"]);
    s = raceAdvance(s, "b", 3); s = raceAdvance(s, "b", 3);
    expect(raceStandings(s)).toEqual([{ id: "a", rank: 1 }, { id: "b", rank: 2 }, { id: "c", rank: 3 }]);
    expect(raceAdvance(s, "a", 1)).toBe(s);
  });
  it("teams on equal distance share the place", () => {
    const s = raceAdvance(raceAdvance(newRace(["a", "b", "c"], 9), "a", 2), "b", 2);
    expect(raceStandings(s).map((x) => x.rank)).toEqual([1, 1, 3]);
  });
});

describe("wheel result", () => {
  it("the server's pick is in range and fair for the rng", () => {
    expect(spinWheel(5, () => 3)).toBe(3);
    expect(spinWheel(0)).toBe(-1);
  });
  it("the final angle lands exactly on the chosen slice and only grows", () => {
    for (const count of [2, 5, 8, 13]) for (let i = 0; i < count; i++) {
      const a = wheelAngle(i, count, 123.4);
      expect(sliceAt(a, count)).toBe(i);
      expect(a).toBeGreaterThan(123.4 + 360);
    }
  });
  it("removes the chosen item only when asked", () => {
    expect(removeItem(["a", "b", "c"], 1, true)).toEqual(["a", "c"]);
    expect(removeItem(["a", "b", "c"], 1, false)).toEqual(["a", "b", "c"]);
  });
});

describe("questions from a book word list", () => {
  it("makes transcription, spelling, part-of-speech and blank questions with stable keys", () => {
    const made = questionsFromWords(1, 2, [{ id: "w1", word: "boat", phonetic: "/bəʊt/", pos: "n." }], (w) => blankOut("The boats are big.", w));
    expect(made.map((m) => m.kind)).toEqual(["TRANSCRIPTION", "SPELLING", "POS", "BLANK"]);
    expect(made[2]!.answer).toBe("noun");
    expect(made[3]!.text).toBe("The _____ are big.");
    expect(new Set(made.map((m) => m.sourceKey)).size).toBe(4);
  });
  it("blankOut matches whole words only", () => {
    expect(blankOut("A boathouse.", "boat")).toBeNull();
    expect(blankOut("Take a taxi", "take a")).toBe("_____ taxi");
  });
});
