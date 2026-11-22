"use client";

import { ArrowDown, ArrowUp, Download, Minus, Printer } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { PageHeader } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link, useRouter } from "@/i18n/navigation";
import type { loadProfitAndLoss } from "@/lib/accounting-db";
import { MonthPicker, useCatLabel, useMoney, useMonthName } from "./bits";
import { PnlChart } from "./PnlChart";

export type Pnl = NonNullable<Awaited<ReturnType<typeof loadProfitAndLoss>>>;
function Change({ d, goodWhenUp = true }: { d: { abs: number; pct: number | null }; goodWhenUp?: boolean }) {
  const t = useTranslations("acc.pnl"); const money = useMoney();
  const up = d.abs > 0, flat = d.abs === 0, good = flat ? null : up === goodWhenUp;
  const Icon = flat ? Minus : up ? ArrowUp : ArrowDown;
  return <span className={`inline-flex items-center gap-1 text-xs font-semibold ${good === null ? "text-muted" : good ? "text-[#0f7a4f]" : "text-pink"}`} data-testid="pnl-change"><Icon className="h-3.5 w-3.5" aria-hidden />{d.abs > 0 ? "+" : ""}{money(d.abs)}{d.pct === null ? ` · ${t("noPrev")}` : ` (${d.pct > 0 ? "+" : ""}${d.pct}%)`}</span>;
}

export function PnlView({ data, month, maxMonth }: { data: Pnl; month: string; maxMonth: string }) {
  const t = useTranslations("acc.pnl"); const ta = useTranslations("acc"); const money = useMoney(); const mname = useMonthName(); const cat = useCatLabel(); const router = useRouter(); const locale = useLocale();
  const s = data.selected, c = data.comparison, q = `month=${month}&locale=${locale}`;
  const kpi = (label: string, value: string, d: { abs: number; pct: number | null } | null, id: string, good = true) => <div className="card p-4"><p className="text-sm text-muted">{label}</p><p className="font-display text-2xl font-bold" data-testid={id}>{value}</p>{d && <Change d={d} goodWhenUp={good} />}</div>;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<>
        <MonthPicker value={month} max={maxMonth} onChange={(m) => router.replace(`/admin/accounting?month=${m}`)} />
        <a href={`/api/accounting/export?${q}&format=xlsx`} download data-testid="pnl-export-xlsx"><Button type="button" variant="ghost"><Download className="h-4 w-4" />Excel</Button></a>
        <a href={`/api/accounting/export?${q}&format=csv`} download data-testid="pnl-export-csv"><Button type="button" variant="ghost"><Download className="h-4 w-4" />CSV</Button></a>
        <a href={`/${locale}/print/accounting?month=${month}`} target="_blank" rel="noreferrer" data-testid="pnl-print"><Button type="button" variant="ghost"><Printer className="h-4 w-4" />{t("print")}</Button></a></>} />
      <p className="mb-4 text-sm text-muted">{mname(month)} · {t("vsPrev", { month: mname(data.previous.month, true) })}</p>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="pnl-kpis">
        {kpi(t("income"), money(s.income), c.income, "pnl-income")}
        {kpi(t("expenses"), money(s.expenses), c.expenses, "pnl-expenses", false)}
        {kpi(t("net"), money(s.net), c.net, "pnl-net")}
        <div className="card p-4"><p className="text-sm text-muted">{t("margin")}</p><p className="font-display text-2xl font-bold" data-testid="pnl-margin">{s.margin === null ? "–" : `${s.margin}%`}</p><p className="text-xs text-muted">{t("marginNote")}</p></div>
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <section className="card p-5"><h2 className="mb-3 font-display text-lg font-semibold">{t("byCategory")}</h2>
          {s.byCategory.length === 0 ? <p className="text-muted" data-testid="pnl-no-expenses">{t("noExpenses")}</p> : <ul className="space-y-2" data-testid="pnl-categories">{s.byCategory.map((x) => <li key={x.categoryId} className="flex justify-between gap-3 text-sm" data-testid="pnl-category-row" data-key={x.key ?? ""}><span>{cat(x)}</span><span className="font-semibold">{money(x.amount)}</span></li>)}</ul>}</section>
        <section className="card p-5"><h2 className="mb-1 font-display text-lg font-semibold">{t("cashSplit")}</h2><p className="mb-3 text-xs text-muted">{t("cashNote")}</p>
          <table className="w-full text-sm" data-testid="pnl-cash"><thead className="text-left text-muted"><tr><th /><th className="text-right">{t("income")}</th><th className="text-right">{t("expenses")}</th></tr></thead>
            <tbody><tr className="border-t border-line/60"><td className="py-1.5 font-semibold">{t("cash")}</td><td className="text-right" data-testid="pnl-income-cash">{money(s.incomeCash)}</td><td className="text-right">{money(s.expensesCash)}</td></tr>
              <tr className="border-t border-line/60"><td className="py-1.5 font-semibold">{t("nonCash")}</td><td className="text-right" data-testid="pnl-income-noncash">{money(s.incomeNonCash)}</td><td className="text-right">{money(s.expensesNonCash)}</td></tr></tbody></table></section>
      </div>
      <section className="card mt-5 p-5"><h2 className="mb-3 font-display text-lg font-semibold">{t("twelve")}</h2><PnlChart series={data.series.map((m) => ({ month: m.month, income: m.income, expenses: m.expenses }))} /></section>
      <section className="card mt-5 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm" data-testid="pnl-monthly">
        <caption className="sr-only">{t("monthly")}</caption>
        <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("month")}</th><th className="p-3 text-right">{t("income")}</th><th className="p-3 text-right">{t("expenses")}</th><th className="p-3 text-right">{t("net")}</th><th className="p-3 text-right">{t("margin")}</th></tr></thead>
        <tbody>{[...data.series].reverse().map((m) => <tr key={m.month} className={`border-t border-line/60 ${m.month === month ? "bg-primary/5 font-semibold" : ""}`} data-testid="pnl-month-row"><td className="p-3">{mname(m.month)}</td><td className="p-3 text-right">{money(m.income)}</td><td className="p-3 text-right">{money(m.expenses)}</td><td className="p-3 text-right">{money(m.net)}</td><td className="p-3 text-right">{m.margin === null ? "–" : `${m.margin}%`}</td></tr>)}</tbody></table></section>
      <section className="mt-6 space-y-2"><h2 className="font-display text-lg font-semibold">{ta("pay.soon")}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">{(["budgets", "recurring", "drawer", "currency"] as const).map((k) => <li key={k} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-sun/60 bg-surface px-4 py-3 opacity-90"><span className="font-display font-semibold">{t(`soonItems.${k}` as never)}</span><ComingSoon /></li>)}</ul>
        <p className="text-sm text-muted"><Link href="/admin/expenses" className="font-semibold text-primary">{ta("exp.title")}</Link> · <Link href="/admin/payroll" className="font-semibold text-primary">{ta("pay.title")}</Link></p></section>
    </>
  );
}
