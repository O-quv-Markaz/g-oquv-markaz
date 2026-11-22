import { describe, expect, it } from "vitest";
import { delta, figuresFor, lastNMonths, prevMonth, profitAndLoss, type ExpenseItem, type IncomeItem } from "./accounting-core";

const inc = (iso: string, amount: number, method = "CASH"): IncomeItem => ({ at: new Date(iso), amount, method });
const exp = (date: string, amount: number, categoryId = "c1", method = "CASH", key: string | null = "rent"): ExpenseItem => ({ date, amount, method, categoryId, categoryKey: key, categoryName: null });

describe("profit and loss for a month", () => {
  const income = [inc("2027-03-10T10:00:00Z", 1_000_000, "CASH"), inc("2027-03-12T10:00:00Z", 500_000, "CARD"), inc("2027-02-10T10:00:00Z", 800_000, "BANK_TRANSFER")];
  const expenses = [exp("2027-03-01", 300_000, "rent", "BANK_TRANSFER"), exp("2027-03-20", 100_000, "other", "CASH", "other"), exp("2027-03-25", 200_000, "rent", "CASH"), exp("2027-02-05", 400_000, "rent")];
  it("income, expenses by category, net, margin and the cash split", () => {
    const f = figuresFor("2027-03", income, expenses);
    expect(f).toMatchObject({ income: 1_500_000, expenses: 600_000, net: 900_000, margin: 60, incomeCash: 1_000_000, incomeNonCash: 500_000, expensesCash: 300_000, expensesNonCash: 300_000 });
    expect(f.byCategory).toEqual([{ categoryId: "rent", key: "rent", name: null, amount: 500_000 }, { categoryId: "other", key: "other", name: null, amount: 100_000 }]);
  });
  it("margin is null without income; losses are negative", () => {
    expect(figuresFor("2027-04", [], [exp("2027-04-02", 50_000)])).toMatchObject({ income: 0, net: -50_000, margin: null });
    expect(figuresFor("2027-03", [inc("2027-03-01T10:00:00Z", 100)], [exp("2027-03-01", 150)])).toMatchObject({ net: -50, margin: -50 });
  });
  it("months follow Tashkent time: a payment at 19:00 UTC on the 31st is already the next month", () => {
    const i = [inc("2027-03-31T18:59:00Z", 10), inc("2027-03-31T19:00:00Z", 20)];
    expect(figuresFor("2027-03", i, []).income).toBe(10); expect(figuresFor("2027-04", i, []).income).toBe(20);
  });
  it("comparison with the previous month: absolute and percent (null when the previous month is zero)", () => {
    const p = profitAndLoss("2027-03", income, expenses);
    expect(p.previous).toMatchObject({ month: "2027-02", income: 800_000, expenses: 400_000, net: 400_000 });
    expect(p.comparison.income).toEqual({ abs: 700_000, pct: 87.5 });
    expect(p.comparison.expenses).toEqual({ abs: 200_000, pct: 50 });
    expect(p.comparison.net).toEqual({ abs: 500_000, pct: 125 });
    expect(delta(5, 0)).toEqual({ abs: 5, pct: null }); expect(delta(-50, -100)).toEqual({ abs: 50, pct: 50 }); expect(delta(0, 100)).toEqual({ abs: -100, pct: -100 });
  });
  it("12-month series ends at the selected month, across a year boundary", () => {
    expect(lastNMonths("2027-03", 12)).toEqual(["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(profitAndLoss("2027-03", income, expenses).series).toHaveLength(12);
    expect(prevMonth("2027-01")).toBe("2026-12");
  });
});
