"use client";

import { useTranslations } from "next-intl";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLocale } from "next-intl";
import { formatMoney } from "@/lib/billing-core";

const COLORS = ["rgb(var(--primary))", "rgb(var(--mint))", "rgb(var(--sun))", "rgb(var(--pink))", "rgb(var(--muted))"];
export default function CategoryBarsInner({ data }: { data: { name: string; amount: number }[] }) {
  const t = useTranslations("acc.exp"); const locale = useLocale();
  return (
    <div className="h-56 w-full" role="img" aria-label={t("chart")} data-testid="category-chart">
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 12, left: 8, bottom: 0 }}>
          <CartesianGrid horizontal={false} stroke="rgb(var(--line))" />
          <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} tickFormatter={(v: number) => (v >= 1_000_000 ? `${Math.round(v / 100_000) / 10}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} />
          <YAxis type="category" dataKey="name" width={110} axisLine={false} tickLine={false} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} />
          <Tooltip cursor={{ fill: "rgb(var(--line) / 0.4)" }} formatter={(v) => formatMoney(Number(v), locale)} contentStyle={{ borderRadius: 16, border: "none", background: "rgb(var(--surface))", color: "rgb(var(--ink))", boxShadow: "var(--shadow-lift)" }} />
          <Bar dataKey="amount" radius={[0, 10, 10, 0]}>{data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
