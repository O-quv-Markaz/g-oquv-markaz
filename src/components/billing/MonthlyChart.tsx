"use client";

import { useLocale, useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@/lib/billing-core";
import { monthShort } from "@/lib/weekday";

/** Collected vs expected for the last 6 months (loaded lazily, Recharts is heavy). Values in millions on the axis. */
export default function MonthlyChart({ series }: { series: { month: string; collected: number; expected: number }[] }) {
  const t = useTranslations("pay.dash");
  const locale = useLocale();
  const data = series.map((s) => ({ ...s, name: monthShort(locale, s.month) }));
  return (
    <div className="h-64 w-full" role="img" aria-label={t("chart")} data-testid="billing-chart">
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={4}>
          <CartesianGrid vertical={false} stroke="rgb(var(--line))" />
          <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} />
          <YAxis axisLine={false} tickLine={false} width={44} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} tickFormatter={(v: number) => (v >= 1_000_000 ? `${Math.round(v / 100_000) / 10}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <Tooltip
            cursor={{ fill: "rgb(var(--line) / 0.4)" }}
            formatter={(v) => formatMoney(Number(v), locale)}
            contentStyle={{ borderRadius: 16, border: "none", background: "rgb(var(--surface))", color: "rgb(var(--ink))", boxShadow: "var(--shadow-lift)" }}
          />
          <Legend iconType="circle" wrapperStyle={{ fontSize: 13 }} />
          <Bar dataKey="expected" name={t("expectedLabel")} fill="rgb(var(--sun))" radius={[10, 10, 4, 4]} animationDuration={1000} />
          <Bar dataKey="collected" name={t("collectedLabel")} fill="rgb(var(--mint))" radius={[10, 10, 4, 4]} animationDuration={1000} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
