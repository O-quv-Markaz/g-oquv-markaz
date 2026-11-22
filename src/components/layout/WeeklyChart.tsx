"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis } from "recharts";

const colors = ["--primary", "--mint", "--sun", "--coral", "--pink", "--primary", "--mint"];

export function WeeklyChart({ data, label }: { data: { d: string; v: number }[]; label: string }) {
  return (
    <div className="h-48 w-full" role="img" aria-label={label}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
          <XAxis dataKey="d" axisLine={false} tickLine={false} tick={{ fill: "rgb(var(--muted))", fontSize: 12 }} />
          <Tooltip formatter={(v) => [`${v} XP`, ""]} labelFormatter={(l) => l}
            cursor={{ fill: "rgb(var(--line) / 0.4)", radius: 12 }}
            contentStyle={{ borderRadius: 16, border: "none", background: "rgb(var(--surface))", color: "rgb(var(--ink))", boxShadow: "var(--shadow-lift)" }}
          />
          <Bar dataKey="v" radius={[12, 12, 12, 12]} animationDuration={1200}>
            {data.map((_, i) => <Cell key={i} fill={`rgb(var(${colors[i]}))`} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
