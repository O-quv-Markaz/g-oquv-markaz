import { describe, expect, it } from "vitest";
import { EXPENSE_METHODS, bpsToPercent, canDo, computeStatement, configInForce, countLessons, formatBps, isMonth, monthInstants, monthRange, percentOfBps, percentToBps, previousMonth, teacherMaySee, totalFrom, validateConfig, validateExpense, type LessonGroup } from "./payroll-core";

describe("percent and basis points", () => {
  it("percent input -> bps and back", () => {
    expect(percentToBps("12.5")).toBe(1250); expect(percentToBps("12,5")).toBe(1250); expect(percentToBps(30)).toBe(3000); expect(percentToBps("0.01")).toBe(1); expect(percentToBps("100")).toBe(10000);
    for (const bad of ["101", "-1", "abc", "12.345", "", "1e2"]) expect(percentToBps(bad), bad).toBeNull();
    expect(bpsToPercent(1250)).toBe(12.5); expect(formatBps(1250)).toBe("12.5%"); expect(formatBps(3000)).toBe("30%"); expect(formatBps(1)).toBe("0.01%");
  });
  it("rounds half up in integer arithmetic", () => {
    expect(percentOfBps(1000, 1250)).toBe(125);
    expect(percentOfBps(5, 1000)).toBe(1); // 0.5 -> 1 (half up)
    expect(percentOfBps(4, 1000)).toBe(0); // 0.4 -> 0
    expect(percentOfBps(15, 1000)).toBe(2); // 1.5 -> 2
    expect(percentOfBps(25, 1000)).toBe(3); // 2.5 -> 3 (not banker's rounding)
    expect(percentOfBps(333333, 3333)).toBe(Math.floor((333333 * 3333 + 5000) / 10000));
    expect(percentOfBps(0, 5000)).toBe(0); expect(percentOfBps(-100, 5000)).toBe(0);
  });
});

describe("months and Tashkent boundaries", () => {
  it("month helpers", () => {
    expect(isMonth("2027-02")).toBe(true); expect(isMonth("2027-13")).toBe(false); expect(isMonth("2027-2")).toBe(false);
    expect(monthRange("2028-02")).toEqual({ first: "2028-02-01", last: "2028-02-29" }); expect(monthRange("2027-12").last).toBe("2027-12-31");
    expect(previousMonth(new Date("2027-01-10T10:00:00Z"))).toBe("2026-12");
    expect(previousMonth(new Date("2026-12-31T20:30:00Z"))).toBe("2026-12"); // already 1 January in Tashkent
  });
  it("a payment at 23:59 on the last day is in the month; 00:00 the next day is not", () => {
    const r = monthInstants("2027-03");
    expect(r.gte.toISOString()).toBe("2027-02-28T19:00:00.000Z"); expect(r.lt.toISOString()).toBe("2027-03-31T19:00:00.000Z");
    const inM = (iso: string) => { const d = new Date(iso); return d >= r.gte && d < r.lt; };
    expect(inM("2027-03-31T18:59:59Z")).toBe(true); expect(inM("2027-03-31T19:00:00Z")).toBe(false); expect(inM("2027-02-28T19:00:00Z")).toBe(true); expect(inM("2027-02-28T18:59:59Z")).toBe(false);
  });
});

describe("effective-dated configurations", () => {
  const c = (effectiveFrom: string, fixedAmount: number | null = null): any => ({ effectiveFrom, fixedAmount, percentBps: null, perLessonRate: null });
  it("the configuration in force at the END of the month is used", () => {
    const list = [c("2027-01-01", 100), c("2027-03-15", 300), c("2027-02-01", 200)];
    expect(configInForce(list, "2027-01")?.fixedAmount).toBe(100);
    expect(configInForce(list, "2027-02")?.fixedAmount).toBe(200);
    expect(configInForce(list, "2027-03")?.fixedAmount).toBe(300); // changed mid-month: the later one applies to the whole month
    expect(configInForce(list, "2027-04")?.fixedAmount).toBe(300);
    expect(configInForce(list, "2026-12")).toBeNull();
    expect(configInForce([c("2027-03-31", 5)], "2027-03")?.fixedAmount).toBe(5); // effective on the last day
    expect(configInForce([c("2027-04-01", 5)], "2027-03")).toBeNull();
  });
  it("validation", () => {
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: 1, percentBps: null, perLessonRate: null })).toBeNull();
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: null, percentBps: null, perLessonRate: null })).toBe("nothingSet");
    expect(validateConfig({ effectiveFrom: "nope", fixedAmount: 1, percentBps: null, perLessonRate: null })).toBe("dateInvalid");
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: -1, percentBps: null, perLessonRate: null })).toBe("amountInvalid");
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: 1.5, percentBps: null, perLessonRate: null })).toBe("amountInvalid");
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: null, percentBps: 10001, perLessonRate: null })).toBe("percentInvalid");
    expect(validateConfig({ effectiveFrom: "2027-01-01", fixedAmount: null, percentBps: 0, perLessonRate: null })).toBeNull();
  });
});

describe("lessons held", () => {
  // Mondays 10:00-11:00 and Wednesdays 14:00-15:00; March 2027: Mondays 1, 8, 15, 22, 29; Wednesdays 3, 10, 17, 24, 31
  const g = (id: string, name: string, start = "2027-01-01"): LessonGroup => ({ id, name, status: "ACTIVE", startDate: new Date(`${start}T00:00:00Z`), endDate: null, schedule: [{ id: "m", weekday: 1, startTime: "10:00", endTime: "11:00" }, { id, weekday: 3, startTime: "14:00", endTime: "15:00" } as any] });
  const none = () => false;
  it("counts only lessons that already ended", () => {
    const now = new Date("2027-03-10T09:00:00Z"); // 14:00 Tashkent on Wed 10 March = lesson starts, ends 15:00 (10:00Z)
    expect(countLessons([g("a", "A")], "2027-03", now, none)[0]!.count).toBe(3); // Mon 1, Wed 3, Mon 8; the Wednesday 10 lesson ends at 15:00 (10:00Z), after "now"
  });
  it("whole month in the past: 10 lessons; cancelled and holiday lessons are excluded", () => {
    const now = new Date("2027-04-05T00:00:00Z");
    expect(countLessons([g("a", "A")], "2027-03", now, none)[0]!.count).toBe(10);
    const ex = (gid: string, _s: string | undefined, d: string) => d === "2027-03-08" || d === "2027-03-17"; // one cancelled, one holiday
    expect(countLessons([g("a", "A")], "2027-03", now, ex)[0]!.count).toBe(8);
  });
  it("month boundaries: a lesson in the last minutes of the month counts, the next month's does not", () => {
    const grp: LessonGroup = { id: "b", name: "B", status: "ACTIVE", startDate: new Date("2027-01-01T00:00:00Z"), endDate: null, schedule: [{ id: "x", weekday: 3, startTime: "23:00", endTime: "23:59" } as any] };
    const now = new Date("2027-04-01T00:00:00Z");
    expect(countLessons([grp], "2027-03", now, none)[0]!.count).toBe(5); // Wed 31 March 23:00 counts
    expect(countLessons([grp], "2027-04", new Date("2027-04-30T00:00:00Z"), none)[0]!.count).toBe(4); // 7, 14, 21, 28 April
  });
  it("a group that started mid-month or ended earlier only counts its own days; an archived group still counts its past", () => {
    const now = new Date("2027-04-05T00:00:00Z");
    expect(countLessons([g("a", "A", "2027-03-20")], "2027-03", now, none)[0]!.count).toBe(4); // Wed 24, 31 and Mon 22, 29
    const ended: LessonGroup = { ...g("a", "A"), status: "ARCHIVED", endDate: new Date("2027-03-09T00:00:00Z") };
    expect(countLessons([ended], "2027-03", now, none)[0]!.count).toBe(3); // Mon 1, Wed 3, Mon 8: the group ended on 9 March
  });
});

describe("statement maths", () => {
  const collected = [{ groupId: "g1", name: "Alpha", amount: 1_000_000 }, { groupId: "g2", name: "Beta", amount: 500_005 }];
  const lessons = [{ groupId: "g1", name: "Alpha", count: 8 }, { groupId: "g2", name: "Beta", count: 4 }];
  it("fixed only", () => { expect(computeStatement({ config: { fixedAmount: 2_000_000, percentBps: null, perLessonRate: null }, collected, lessons, adjustments: [] })).toMatchObject({ fixedAmount: 2_000_000, percentAmount: 0, lessonsAmount: 0, total: 2_000_000 }); });
  it("percent only: base is the sum of the teacher's groups, rounded half up", () => {
    const s = computeStatement({ config: { fixedAmount: null, percentBps: 3000, perLessonRate: null }, collected, lessons, adjustments: [] });
    expect(s.collectedBase).toBe(1_500_005); expect(s.percentAmount).toBe(450_002); // 450001.5 -> 450002
    expect(s.total).toBe(450_002);
  });
  it("per lesson only", () => { expect(computeStatement({ config: { fixedAmount: null, percentBps: null, perLessonRate: 50_000 }, collected, lessons, adjustments: [] })).toMatchObject({ lessonsCount: 12, lessonsAmount: 600_000, total: 600_000 }); });
  it("all three add up, plus adjustments", () => {
    const s = computeStatement({ config: { fixedAmount: 1_000_000, percentBps: 1000, perLessonRate: 25_000 }, collected, lessons, adjustments: [200_000, -50_000] });
    expect(s).toMatchObject({ fixedAmount: 1_000_000, percentAmount: 150_001, lessonsAmount: 300_000, adjustmentsTotal: 150_000, total: 1_600_001, negative: false });
    expect(s.lines).toEqual([{ groupId: "g1", name: "Alpha", collected: 1_000_000, lessons: 8 }, { groupId: "g2", name: "Beta", collected: 500_005, lessons: 4 }]);
  });
  it("no configuration gives zero; empty inputs are fine", () => { expect(computeStatement({ config: null, collected: [], lessons: [], adjustments: [] })).toMatchObject({ total: 0, negative: false, lines: [] }); });
  it("a negative sum is clamped to zero and flagged", () => {
    const s = computeStatement({ config: { fixedAmount: 100_000, percentBps: null, perLessonRate: null }, collected: [], lessons: [], adjustments: [-250_000] });
    expect(s).toMatchObject({ rawTotal: -150_000, total: 0, negative: true });
    expect(totalFrom({ fixedAmount: 100_000, percentAmount: 0, lessonsAmount: 0 }, 50_000)).toEqual({ rawTotal: 150_000, total: 150_000, negative: false });
    expect(totalFrom({ fixedAmount: 100_000, percentAmount: 0, lessonsAmount: 0 }, -500_000)).toMatchObject({ total: 0, negative: true });
  });
});

describe("status transitions", () => {
  it("allowed only from the right status", () => {
    expect(canDo("DRAFT", "recalculate") && canDo("DRAFT", "adjust") && canDo("DRAFT", "approve")).toBe(true);
    expect(canDo("APPROVED", "recalculate")).toBe(false); expect(canDo("APPROVED", "adjust")).toBe(false); expect(canDo("PAID", "approve")).toBe(false);
    expect(canDo("APPROVED", "pay")).toBe(true); expect(canDo("DRAFT", "pay")).toBe(false); expect(canDo("PAID", "pay")).toBe(false);
    expect(canDo("APPROVED", "unapprove")).toBe(true); expect(canDo("PAID", "unapprove")).toBe(false);
    expect(canDo("PAID", "voidPayout")).toBe(true); expect(canDo("APPROVED", "voidPayout")).toBe(false);
  });
  it("teachers see approved and paid only", () => { expect(["DRAFT", "APPROVED", "PAID"].map(teacherMaySee)).toEqual([false, true, true]); });
});

describe("expense validation", () => {
  const ok = { amount: 250_000, date: "2027-03-05", method: "CASH", categoryId: "c1" };
  it("accepts a normal expense; refuses bad amounts, future dates, bad methods", () => {
    expect(validateExpense(ok, "2027-03-05")).toBeNull();
    expect(validateExpense({ ...ok, amount: 0 }, "2027-03-05")).toBe("amountInvalid"); expect(validateExpense({ ...ok, amount: -5 }, "2027-03-05")).toBe("amountInvalid"); expect(validateExpense({ ...ok, amount: 1.5 }, "2027-03-05")).toBe("amountInvalid");
    expect(validateExpense({ ...ok, date: "2027-03-06" }, "2027-03-05")).toBe("dateFuture"); expect(validateExpense({ ...ok, date: "2027-02-30" }, "2027-03-05")).toBe("dateInvalid");
    expect(validateExpense({ ...ok, method: "BITCOIN" }, "2027-03-05")).toBe("methodInvalid"); expect(validateExpense({ ...ok, categoryId: "" }, "2027-03-05")).toBe("categoryRequired");
    expect(EXPENSE_METHODS).toHaveLength(4);
  });
});
