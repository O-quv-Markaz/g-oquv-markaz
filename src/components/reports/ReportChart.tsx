"use client";

import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const COLORS = ["--primary", "--mint", "--sun", "--pink", "--coral", "--deep"];
const col = (i: number) => `rgb(var(${COLORS[i % COLORS.length]}))`;
type R = Record<string, string | number | null>;

/** Recharts, fetched only when a report page is opened (see ReportChartLazy). */
export default function ReportChart({ kind, x, y, rows, labels }: { kind: "bar" | "line" | "pie"; x: string; y: string[]; rows: R[]; labels: Record<string, string> }) {
  const data = rows.map((r) => ({ ...r, [x]: String(r[x] ?? "") }));
  const tip = { contentStyle: { borderRadius: 16, border: "none", background: "rgb(var(--surface))", color: "rgb(var(--ink))", boxShadow: "var(--shadow-lift)" } };
  const axis = { tick: { fill: "rgb(var(--muted))", fontSize: 12 }, axisLine: false, tickLine: false } as const;
  return (
    <div className="h-64 w-full" role="img" aria-label={labels.chart} data-testid="report-chart">
      <ResponsiveContainer>
        {kind === "pie" ? (
          <PieChart><Tooltip {...tip} /><Legend /><Pie data={data} dataKey={y[0]!} nameKey={x} outerRadius="80%" innerRadius="45%" paddingAngle={2}>{data.map((_, i) => <Cell key={i} fill={col(i)} />)}</Pie></PieChart>
        ) : kind === "line" ? (
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line) / 0.6)" /><XAxis dataKey={x} {...axis} /><YAxis {...axis} width={44} /><Tooltip {...tip} />{y.length > 1 && <Legend />}{y.map((k, i) => <Line key={k} type="monotone" dataKey={k} name={labels[k] ?? k} stroke={col(i)} strokeWidth={3} dot={false} />)}</LineChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}><CartesianGrid strokeDasharray="3 3" stroke="rgb(var(--line) / 0.6)" vertical={false} /><XAxis dataKey={x} {...axis} interval={0} tickFormatter={(v: string) => (v.length > 12 ? `${v.slice(0, 11)}…` : v)} /><YAxis {...axis} width={44} /><Tooltip {...tip} cursor={{ fill: "rgb(var(--line) / 0.3)" }} />{y.length > 1 && <Legend />}{y.map((k, i) => <Bar key={k} dataKey={k} name={labels[k] ?? k} fill={col(i)} radius={[8, 8, 0, 0]} animationDuration={900} />)}</BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
