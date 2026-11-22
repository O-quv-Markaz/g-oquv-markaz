import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PrintButton } from "@/components/reports/PrintButton";
import { PrintHeader } from "@/components/reports/PrintHeader";
import { loadProfitAndLoss } from "@/lib/accounting-db";
import { getCenterProfile } from "@/lib/center-profile";
import { getNow } from "@/lib/now";
import { isMonth } from "@/lib/payroll-core";
import { localDateKey } from "@/lib/schedule";
import { monthLong } from "@/lib/weekday";
import { requireUser } from "@/lib/session";

/** Printable accounting summary (admin only: anyone else gets a 404). */
export default async function AccountingPrint({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const sp = await searchParams, cur = localDateKey(getNow()).slice(0, 7);
  const month = sp.month && isMonth(sp.month) && sp.month <= cur ? sp.month : cur;
  const data = await loadProfitAndLoss(user, month);
  if (!data) notFound();
  const [t, tc, f, center] = await Promise.all([getTranslations("acc.pnl"), getTranslations("acc"), getFormatter(), getCenterProfile()]);
  const lang = (["uz", "ru"].includes(locale) ? locale : "en") as "en" | "uz" | "ru", cur$ = t("currency");
  const n = (v: number) => `${f.number(v)} ${cur$}`, s = data.selected;
  const mn = (m: string) => monthLong(lang, m);
  return (
    <main className="mx-auto max-w-[210mm] bg-white p-6 text-black print:p-0" data-testid="accounting-print">
      <style>{`@page{size:A4;margin:12mm}@media print{body{background:#fff!important}.no-print{display:none!important}}`}</style>
      <div className="no-print mb-4 flex justify-end"><PrintButton /></div>
      <PrintHeader center={center} locale={lang} title={t("title")} sub={mn(month)} />
      <table className="mt-4 w-full text-sm"><tbody>
        {([["income", s.income], ["expenses", s.expenses], ["net", s.net]] as const).map(([k, v]) => <tr key={k} className="border-b border-black/20"><td className="py-1.5 font-semibold">{t(k)}</td><td className="text-right" data-testid={`print-${k}`}>{n(v)}</td></tr>)}
        <tr className="border-b border-black/20"><td className="py-1.5 font-semibold">{t("margin")}</td><td className="text-right">{s.margin === null ? "–" : `${s.margin}%`}</td></tr></tbody></table>
      <h2 className="mt-5 font-bold">{t("byCategory")}</h2>
      <table className="mt-1 w-full text-sm"><tbody>{s.byCategory.map((c) => <tr key={c.categoryId} className="border-b border-black/10"><td className="py-1">{c.key ? tc(`cat.${c.key}` as never) : c.name}</td><td className="text-right">{n(c.amount)}</td></tr>)}</tbody></table>
      <h2 className="mt-5 font-bold">{t("monthly")}</h2>
      <table className="mt-1 w-full text-xs"><thead><tr className="text-left"><th>{t("month")}</th><th className="text-right">{t("income")}</th><th className="text-right">{t("expenses")}</th><th className="text-right">{t("net")}</th></tr></thead><tbody>{[...data.series].reverse().map((m) => <tr key={m.month} className="border-t border-black/10"><td>{mn(m.month)}</td><td className="text-right">{n(m.income)}</td><td className="text-right">{n(m.expenses)}</td><td className="text-right">{n(m.net)}</td></tr>)}</tbody></table>
    </main>
  );
}
