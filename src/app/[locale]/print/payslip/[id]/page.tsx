import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PrintButton } from "@/components/reports/PrintButton";
import { PrintHeader } from "@/components/reports/PrintHeader";
import { getCenterProfile } from "@/lib/center-profile";
import { formatBps } from "@/lib/payroll-core";
import { statementForTeacher } from "@/lib/payroll-db";
import { dayMedium, monthLong } from "@/lib/weekday";
import { requireUser } from "@/lib/session";

/** Printable payslip (A5). Admin: any statement; teacher: only their OWN approved / paid one. Anything else is a 404. */
export default async function PayslipPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const s = await statementForTeacher(user, id);
  if (!s) notFound();
  const [t, tm, f, center] = await Promise.all([getTranslations("acc.pay"), getTranslations("acc.method"), getFormatter(), getCenterProfile()]);
  const lang = (["uz", "ru"].includes(locale) ? locale : "en") as "en" | "uz" | "ru";
  const cur = t("currency"), n = (v: number) => `${f.number(v)} ${cur}`;
  const month = monthLong(lang, s.month);
  const row = (k: string, v: string, tid: string, sub?: string) => <div className="flex justify-between gap-4 border-b border-dashed border-black/30 py-1.5"><dt className="text-black/70">{k}{sub && <span className="block text-[10px]">{sub}</span>}</dt><dd className="text-right font-semibold" data-testid={tid}>{v}</dd></div>;
  return (
    <main className="mx-auto max-w-[148mm] bg-white p-6 text-black print:p-0" data-testid="payslip-page">
      <style>{`@page{size:A5;margin:8mm}@media print{body{background:#fff!important}.no-print{display:none!important}}`}</style>
      <div className="no-print mb-4 flex justify-end"><PrintButton /></div>
      <PrintHeader center={center} locale={lang} />
      <h1 className="mt-4 text-center text-lg font-bold tracking-wide">{t("payslip")} · {month}</h1>
      <dl className="mt-3 text-sm">
        {row(t("teacher"), s.teacher, "ps-teacher")}
        {row(t("status"), t(`st.${s.status}` as never), "ps-status")}
        {row(t("fixed"), n(s.fixedAmount), "ps-fixed")}
        {row(t("percentAmount"), n(s.percentAmount), "ps-percent", t("percentSub", { base: n(s.collectedBase), pct: formatBps(s.percentBps) }))}
        {row(t("lessonsAmount"), n(s.lessonsAmount), "ps-lessons", t("lessonsSub", { n: s.lessonsCount, rate: n(s.perLessonRate) }))}
        {s.adjustments.map((a) => row(a.reason, `${a.amount > 0 ? "+" : ""}${n(a.amount)}`, "ps-adjustment"))}
        <div className="flex justify-between gap-4 pt-2 text-base"><dt className="font-bold">{t("total")}</dt><dd className="font-bold" data-testid="ps-total">{n(s.total)}</dd></div>
        {s.payoutDate && row(t("paidOn"), `${dayMedium(lang, s.payoutDate)}${s.payoutMethod ? ` · ${tm(s.payoutMethod as never)}` : ""}`, "ps-paid")}
      </dl>
      {s.lines.length > 0 && <table className="mt-4 w-full text-left text-xs"><thead><tr><th>{t("group")}</th><th className="text-right">{t("collected")}</th><th className="text-right">{t("lessons")}</th></tr></thead><tbody>{s.lines.map((l) => <tr key={l.groupId} className="border-t border-black/20"><td>{l.name}</td><td className="text-right">{n(l.collected)}</td><td className="text-right">{l.lessons}</td></tr>)}</tbody></table>}
    </main>
  );
}
