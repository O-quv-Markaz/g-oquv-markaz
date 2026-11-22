"use client";

import { useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/billing-core";
import { monthShort } from "@/lib/weekday";

/** Income vs expenses for 12 months (lazy: Recharts is heavy). */
export default function PnlChartInner({ series }: { series: { month: string; income: number; expenses: number }[] }) {
  const t = useTranslations("acc.pnl"); const locale = useLocale();
  const data = series.map((s) => ({ ...s, name: monthShort(locale, s.month) }));
  return (
    <div className="h-64 w-full" role="img" aria-label={t("chart")} data-testid="pnl-chart">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={4}>
          <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} tickFormatter={(v: number) => (v >= 1_000_000 ? `${Math.round(v / 100_000) / 10}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip cursor={{ fill: "rgb(var(--line) / 0.4)" }} formatter={(v) => formatMoney(Number(v), locale)} contentStyle={{ borderRadius: 16, border: "none", background: "rgb(var(--surface))", color: "rgb(var(--ink))", boxShadow: "var(--shadow-lift)" }} />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 13 }} />
          <Bar dataKey="income" name={t("income")} fill="rgb(var(--mint))" radius={[10, 10, 4, 4]} />
          <Bar dataKey="expenses" name={t("expenses")} fill="rgb(var(--pink))" radius={[10, 10, 4, 4]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
