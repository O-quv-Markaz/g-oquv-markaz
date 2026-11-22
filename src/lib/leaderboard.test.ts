import { describe, expect, it, vi } from "vitest";
import { shapeBoard, type Candidate } from "./leaderboard";

vi.mock("./db", () => ({ db: {} }));
const c = (userId: string, fullName: string, xp: number, reachedAt: number, visible = true): Candidate => ({ userId, fullName, avatarUrl: null, visible, level: 1, xp, reachedAt });
const sorted = [c("a", "Ali Valiyev", 90, 1), c("b", "Bobur Karimov", 60, 2, false), c("d", "Dilnoza Rahimova", 60, 3), c("e", "Eldor Ortiqov", 10, 4)];

describe("shapeBoard", () => {
  it("students see first name + last initial, never an opted-out classmate", () => {
    const r = shapeBoard(sorted, "e", false);
    expect(r.top.map((x) => x.name)).toEqual(["Ali V.", "Dilnoza R.", "Eldor O."]);
    expect(r.top.map((x) => x.rank)).toEqual([1, 2, 3]);
    expect(r.me).toMatchObject({ rank: 3, xp: 10, gapToNext: 51, nextName: "Dilnoza R." });
  });
  it("an opted-out student still sees their own private rank, others do not see them", () => {
    const mine = shapeBoard(sorted, "b", false);
    expect(mine.me).toMatchObject({ rank: 2, name: "Bobur K.", gapToNext: 31 });
    expect(shapeBoard(sorted, "a", false).top.some((x) => x.userId === "b")).toBe(false);
  });
  it("staff see everybody with full names", () => {
    const r = shapeBoard(sorted, "t", true);
    expect(r.top).toHaveLength(4);
    expect(r.top[1]!.name).toBe("Bobur Karimov");
    expect(r.me).toBeNull();
  });
  it("leader has no gap; list is capped", () => {
    expect(shapeBoard(sorted, "a", false).me!.gapToNext).toBeNull();
    const many = Array.from({ length: 30 }, (_, i) => c(`u${i}`, `N${i} Z`, 100 - i, i));
    expect(shapeBoard(many, "u25", false).top).toHaveLength(20);
    expect(shapeBoard(many, "u25", false).me!.rank).toBe(26);
  });
});
