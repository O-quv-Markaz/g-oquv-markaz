import "server-only";
import { getTranslations } from "next-intl/server";
import { auditExport, safeLocale } from "./export-scope";
import { csvResponse, xlsxResponse } from "./export-stream";
import { EXPORT_ROW_LIMIT, type ExportSheet } from "./export-core";
import { getCenterProfile } from "./center-profile";
import { expensesForExport, type ExpenseFilters } from "./expense-db";
import { statementsForExport } from "./payroll-db";
import { loadProfitAndLoss } from "./accounting-db";
import type { CurrentUser } from "./session";

type U = Pick<CurrentUser, "id" | "role">;
export type Tr = (k: string, v?: Record<string, string | number>) => string;
export const catLabel = (t: Tr, c: { key: string | null; name: string | null }) => (c.key ? t(`cat.${c.key}`) : c.name ?? "");
const safeName = (s: string) => s.replace(/[^\p{L}\p{N}._-]+/gu, "_");
async function tr(locale: string): Promise<Tr> { const t = await getTranslations({ locale, namespace: "acc" }); return (k, v) => t(k as never, v as never); }
function send(format: string, name: string, sheets: ExportSheet[], title: string) {
  const file = `${safeName(name)}.${format}`;
  return format === "csv" ? csvResponse(file, sheets) : xlsxResponse(file, sheets, { title, creator: "Export" });
}

export async function expensesExport(user: U, p: URLSearchParams): Promise<Response> {
  const format = p.get("format") === "csv" ? "csv" : "xlsx", locale = safeLocale(p.get("locale"));
  const f: ExpenseFilters = { from: p.get("from") || undefined, to: p.get("to") || undefined, category: p.get("category") || undefined, method: p.get("method") || undefined, status: p.get("status") || undefined, q: p.get("q") || undefined };
  const out = await expensesForExport(user, f, EXPORT_ROW_LIMIT);
  if (!out) return Response.json({ error: "forbidden" }, { status: 403 });
  const [t, center] = await Promise.all([tr(locale), getCenterProfile()]);
  const sheet: ExportSheet = { name: t("exp.title"), columns: [{ key: "date", header: t("exp.date"), type: "date" }, { key: "category", header: t("exp.category") }, { key: "payee", header: t("exp.payee") }, { key: "method", header: t("exp.method") }, { key: "amount", header: t("exp.amount"), type: "money" }, { key: "status", header: t("exp.status") }, { key: "note", header: t("exp.note") }, { key: "voidReason", header: t("exp.voidReason") }, { key: "by", header: t("exp.by") }],
    rows: out.rows.map((r) => ({ date: r.date, category: catLabel(t, r.category), payee: r.payee, method: t(`method.${r.method}`), amount: r.amount, status: t(`exp.st.${r.status}`), note: r.note, voidReason: r.voidReason ?? "", by: r.createdBy.fullName })) };
  await auditExport(user, "expenses", format, { ...f, truncated: out.truncated }, out.rows.length, false);
  return send(format, `${center.name}-expenses`, [sheet], t("exp.title"));
}

export async function payrollExport(user: U, p: URLSearchParams): Promise<Response> {
  const format = p.get("format") === "csv" ? "csv" : "xlsx", locale = safeLocale(p.get("locale")), month = p.get("month") ?? "";
  const rows = await statementsForExport(user, month);
  if (!rows) return Response.json({ error: "forbidden" }, { status: 403 });
  const [t, center] = await Promise.all([tr(locale), getCenterProfile()]);
  const sheet: ExportSheet = { name: t("pay.title"), columns: [{ key: "teacher", header: t("pay.teacher") }, { key: "status", header: t("pay.status") }, { key: "fixed", header: t("pay.fixed"), type: "money" }, { key: "base", header: t("pay.collected"), type: "money" }, { key: "percent", header: t("pay.percentAmount"), type: "money" }, { key: "lessons", header: t("pay.lessons"), type: "number" }, { key: "lessonsAmount", header: t("pay.lessonsAmount"), type: "money" }, { key: "adj", header: t("pay.adjustments"), type: "money" }, { key: "total", header: t("pay.total"), type: "money" }, { key: "paid", header: t("pay.paidOn"), type: "date" }],
    rows: rows.map((r) => ({ teacher: r.teacher, status: t(`pay.st.${r.status}`), fixed: r.fixedAmount, base: r.collectedBase, percent: r.percentAmount, lessons: r.lessonsCount, lessonsAmount: r.lessonsAmount, adj: r.adjustmentsTotal, total: r.total, paid: r.payoutDate ?? "" })) };
  await auditExport(user, "payroll", format, { month }, rows.length, false);
  return send(format, `${center.name}-payroll-${month}`, [sheet], t("pay.title"));
}

export async function accountingExport(user: U, p: URLSearchParams): Promise<Response> {
  const format = p.get("format") === "csv" ? "csv" : "xlsx", locale = safeLocale(p.get("locale")), month = p.get("month") ?? "";
  const r = await loadProfitAndLoss(user, month);
  if (!r) return Response.json({ error: "forbidden" }, { status: 403 });
  const [t, center] = await Promise.all([tr(locale), getCenterProfile()]);
  const sheet: ExportSheet = { name: t("pnl.monthly"), columns: [{ key: "month", header: t("pnl.month") }, { key: "income", header: t("pnl.income"), type: "money" }, { key: "expenses", header: t("pnl.expenses"), type: "money" }, { key: "net", header: t("pnl.net"), type: "money" }, { key: "margin", header: t("pnl.margin"), type: "percent" }, { key: "incomeCash", header: t("pnl.incomeCash"), type: "money" }, { key: "incomeNonCash", header: t("pnl.incomeNonCash"), type: "money" }],
    rows: r.series.map((m) => ({ month: m.month, income: m.income, expenses: m.expenses, net: m.net, margin: m.margin ?? "", incomeCash: m.incomeCash, incomeNonCash: m.incomeNonCash })) };
  const cats: ExportSheet = { name: t("pnl.byCategory"), columns: [{ key: "category", header: t("exp.category") }, { key: "amount", header: t("exp.amount"), type: "money" }], rows: r.selected.byCategory.map((c) => ({ category: catLabel(t, c), amount: c.amount })) };
  await auditExport(user, "accounting", format, { month }, r.series.length + cats.rows.length, false);
  return send(format, `${center.name}-accounting-${month}`, [sheet, cats], t("pnl.title"));
}
