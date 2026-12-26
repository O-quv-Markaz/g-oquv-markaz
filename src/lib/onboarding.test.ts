import { describe, expect, it } from "vitest";
import { missingRequired, parseAnswer } from "./onboarding";

describe("parseAnswer", () => {
  it("accepts valid single and multi answers", () => {
    expect(parseAnswer("currentLevel", "B1")).toBe("B1");
    expect(parseAnswer("reasons", ["job", "travel", "job"])).toEqual(["job", "travel"]);
  });
  it("rejects unknown options and wrong shapes", () => {
    expect(parseAnswer("currentLevel", "Z9")).toBeNull();
    expect(parseAnswer("reasons", "job")).toBeNull();
    expect(parseAnswer("reasons", ["job", "nope"])).toBeNull();
    expect(parseAnswer("nope", "x")).toBeNull();
  });
});

describe("missingRequired", () => {
  it("treats the source question as optional and requires text for 'other'", () => {
    const full = { reasons: ["job"], currentLevel: "A1", targetLevel: "B1", futureGoal: "other", skills: ["speaking"], learningStyle: ["games"], priorStudy: "never", weeklyTime: "lt2", studyTime: "evening", dailyGoal: "15" };
    expect(missingRequired(full)).toEqual(["futureGoal"]);
    expect(missingRequired({ ...full, futureGoalOther: "Open a school" })).toEqual([]);
  });
});
