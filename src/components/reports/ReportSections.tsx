"use client";

import { useLocale, useTranslations } from "next-intl";
import { EmptyState } from "@/components/admin/common";
import type { LocalSection } from "@/lib/report-format";
import { ReportChart } from "./ReportChartLazy";

const fmtNum = (loc: string, v: number, type?: string) => new Intl.NumberFormat(loc === "uz" ? "uz-Latn-UZ" : loc === "ru" ? "ru-RU" : "en-GB", { maximumFractionDigits: type === "percent" || type === "number" ? 1 : 0 }).format(v);

/** Each section: a lazy chart and the table under it. */
export function ReportSections({ sections }: { sections: LocalSection[] }) {
  const t = useTranslations("rep");
  const loc = useLocale();
  return (
    <div className="space-y-6" data-testid="report-sections">
      {sections.map((s) => {
        const hasData = s.rows.length > 0;
        const labels = { chart: s.title, ...Object.fromEntries(s.columns.map((c) => [c.key, c.header])) };
        return (
          <section key={s.id} className="card p-5 sm:p-6" data-testid="report-section" data-id={s.id}>
            <h2 className="text-xl font-semibold">{s.title}</h2>
            {!hasData ? <div className="mt-3"><EmptyState compact title={t("noData")} text={t("noDataText")} /></div> : (
              <>
                {s.chart && <div className="mt-3"><ReportChart kind={s.chart.kind} x={s.chart.x} y={s.chart.y} rows={s.rows as never} labels={labels} /></div>}
                <div className="mt-3 overflow-x-auto rounded-2xl ring-1 ring-line">
                  <table className="w-full min-w-[480px] text-left text-sm" data-testid="report-table">
                    <thead className="bg-surface-2 text-muted"><tr>{s.columns.map((c) => <th key={c.key} className={`p-3 font-display font-semibold ${c.type && c.type !== "text" && c.type !== "date" ? "text-right" : ""}`}>{c.header}</th>)}</tr></thead>
                    <tbody>{s.rows.map((r, i) => (
                      <tr key={i} className="border-t border-line/60">{s.columns.map((c) => { const v = r[c.key]; const num = typeof v === "number"; return <td key={c.key} className={`p-3 ${num ? "text-right tabular-nums" : ""}`}>{v === null || v === undefined ? "–" : num ? `${fmtNum(loc, v, c.type)}${c.type === "percent" ? "%" : ""}` : String(v)}</td>; })}</tr>
                    ))}</tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        );
      })}
    </div>
  );
}
