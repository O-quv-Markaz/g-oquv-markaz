import "server-only";
import { db } from "./db";
import { profitAndLoss, lastNMonths, type ExpenseItem, type IncomeItem } from "./accounting-core";
import { can } from "./permissions";
import { isMonth, monthInstants, monthRange } from "./payroll-core";
import type { CurrentUser } from "./session";

/** P&L for a month and the 12 months up to it. Income = net collected payments (voided excluded), expenses = ACTIVE expenses (salaries included). Admin only. */
export async function loadProfitAndLoss(u: Pick<CurrentUser, "id" | "role">, month: string) {
  if (!can(u, "pnl:view") || !isMonth(month)) return null;
  const first = lastNMonths(month, 13)[0]!; // one extra month so the previous-month comparison exists for the oldest bar too
  const from = monthInstants(first).gte, to = monthInstants(month).lt;
  const [pays, exps] = await Promise.all([
    db.payment.findMany({ where: { status: "ACTIVE", paidAt: { gte: from, lt: to } }, select: { paidAt: true, amount: true, method: true } }),
    db.expense.findMany({ where: { status: "ACTIVE", date: { gte: monthRange(first).first, lte: monthRange(month).last } }, select: { date: true, amount: true, method: true, category: { select: { id: true, key: true, name: true } } } }),
  ]);
  const income: IncomeItem[] = pays.map((p) => ({ at: p.paidAt, amount: p.amount, method: p.method }));
  const expenses: ExpenseItem[] = exps.map((e) => ({ date: e.date, amount: e.amount, method: e.method, categoryId: e.category.id, categoryKey: e.category.key, categoryName: e.category.name }));
  return profitAndLoss(month, income, expenses);
}
