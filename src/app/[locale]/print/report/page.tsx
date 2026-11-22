import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PrintButton } from "@/components/reports/PrintButton";
import { PrintHeader } from "@/components/reports/PrintHeader";
import { getCenterProfile } from "@/lib/center-profile";
import { localizer } from "@/lib/export-scope";
import { getNow } from "@/lib/now";
import { REPORT_KINDS, normalizeRange, type ReportKind } from "@/lib/report-core";
import { buildReport } from "@/lib/report-db";
import { localizeSection } from "@/lib/report-format";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

/** Print-friendly report (tables only, white, A4). Browser print to PDF. Authorized exactly like the screen. */
export default async function PrintReportPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const sp = await searchParams;
  const kind = (REPORT_KINDS.includes(sp.report as ReportKind) ? sp.report : "attendance") as ReportKind;
  const now = getNow();
  const range = normalizeRange(sp.from, sp.to, localDateKey(now));
  const result = await buildReport(user, kind, { ...range, groupId: sp.group || undefined, teacherId: user.role === "ADMIN" ? sp.teacher || undefined : undefined }, now);
  if (!result) notFound(); // finance for a teacher, etc.
  const [t, L, center] = await Promise.all([getTranslations("rep"), localizer(locale), getCenterProfile()]);
  const sections = result.sections.map((s) => localizeSection(s, L));
  const lang = (["uz", "ru"].includes(locale) ? locale : "en") as "en" | "uz" | "ru";
  return (
    <main className="mx-auto max-w-[210mm] bg-white p-6 text-black print:p-0" data-testid="print-report-page">
      <style>{`@page{size:A4;margin:12mm}@media print{body{background:#fff!important}.no-print{display:none!important}}`}</style>
      <div className="no-print mb-4 flex justify-end"><PrintButton /></div>
      <PrintHeader center={center} locale={lang} title={t(`tabs.${kind}`)} sub={`${range.from} – ${range.to}`} />
      {sections.map((s) => (
        <section key={s.id} className="mt-5 break-inside-avoid">
          <h2 className="mb-1 text-base font-bold">{s.title}</h2>
          <table className="w-full border-collapse text-xs"><thead><tr>{s.columns.map((c) => <th key={c.key} className="border border-black/40 bg-black/5 px-2 py-1 text-left">{c.header}</th>)}</tr></thead>
            <tbody>{s.rows.length === 0 ? <tr><td colSpan={s.columns.length} className="border border-black/30 px-2 py-1 text-center">{t("noData")}</td></tr> : s.rows.map((r, i) => <tr key={i}>{s.columns.map((c) => { const v = r[c.key]; return <td key={c.key} className="border border-black/30 px-2 py-1">{v === null || v === undefined ? "–" : typeof v === "number" ? `${new Intl.NumberFormat(lang === "uz" ? "uz-Latn-UZ" : lang === "ru" ? "ru-RU" : "en-GB", { maximumFractionDigits: 1 }).format(v)}${c.type === "percent" ? "%" : ""}` : String(v)}</td>; })}</tr>)}</tbody></table>
        </section>
      ))}
      <p className="mt-6 text-center text-[10px]">{center.name} · {t("printedOn", { date: localDateKey(now) })}</p>
    </main>
  );
}
