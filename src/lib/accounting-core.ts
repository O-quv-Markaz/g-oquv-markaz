/** Profit and loss maths. Pure: money in whole UZS, months "YYYY-MM", payments grouped by Asia/Tashkent month. */
import { monthsBetween, monthOfInstant, percentOf } from "./report-core";

export interface IncomeItem { at: Date; amount: number; method: string }
export interface ExpenseItem { date: string; amount: number; method: string; categoryId: string; categoryKey: string | null; categoryName: string | null }
export interface CatAmount { categoryId: string; key: string | null; name: string | null; amount: number }
export interface MonthFigures {
  month: string; income: number; expenses: number; net: number; margin: number | null;
  incomeCash: number; incomeNonCash: number; expensesCash: number; expensesNonCash: number; byCategory: CatAmount[];
}
const isCash = (m: string) => m === "CASH";
export function figuresFor(month: string, income: readonly IncomeItem[], expenses: readonly ExpenseItem[]): MonthFigures {
  const inc = income.filter((i) => monthOfInstant(i.at) === month), exp = expenses.filter((e) => e.date.startsWith(month));
  const sum = (xs: readonly { amount: number }[]) => xs.reduce((n, x) => n + x.amount, 0);
  const income$ = sum(inc), expenses$ = sum(exp), net = income$ - expenses$;
  const cats = new Map<string, CatAmount>();
  for (const e of exp) { const c = cats.get(e.categoryId) ?? { categoryId: e.categoryId, key: e.categoryKey, name: e.categoryName, amount: 0 }; c.amount += e.amount; cats.set(e.categoryId, c); }
  return {
    month, income: income$, expenses: expenses$, net, margin: income$ > 0 ? Math.round((net / income$) * 1000) / 10 : null,
    incomeCash: sum(inc.filter((i) => isCash(i.method))), incomeNonCash: sum(inc.filter((i) => !isCash(i.method))),
    expensesCash: sum(exp.filter((e) => isCash(e.method))), expensesNonCash: sum(exp.filter((e) => !isCash(e.method))),
    byCategory: [...cats.values()].sort((a, b) => b.amount - a.amount),
  };
}
export interface Delta { abs: number; pct: number | null }
/** Absolute change and percent change vs the previous month (null percent when the previous value is 0). */
export const delta = (cur: number, prev: number): Delta => ({ abs: cur - prev, pct: prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10 });
export const prevMonth = (m: string) => { const y = Number(m.slice(0, 4)), mo = Number(m.slice(5, 7)); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
export const lastNMonths = (end: string, n = 12): string[] => { let start = end; for (let i = 1; i < n; i++) start = prevMonth(start); return monthsBetween(`${start}-01`, `${end}-01`); };

export function profitAndLoss(month: string, income: readonly IncomeItem[], expenses: readonly ExpenseItem[]) {
  const series = lastNMonths(month, 12).map((m) => figuresFor(m, income, expenses));
  const selected = figuresFor(month, income, expenses), previous = figuresFor(prevMonth(month), income, expenses);
  return { series, selected, previous, comparison: { income: delta(selected.income, previous.income), expenses: delta(selected.expenses, previous.expenses), net: delta(selected.net, previous.net) } };
}
export { percentOf };
