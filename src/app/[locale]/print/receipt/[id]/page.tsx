import { notFound } from "next/navigation";
import { getFormatter, getTranslations, setRequestLocale } from "next-intl/server";
import { PrintButton } from "@/components/reports/PrintButton";
import { PrintHeader } from "@/components/reports/PrintHeader";
import { getCenterProfile } from "@/lib/center-profile";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

/** Printable receipt (A5 / thermal friendly). Admin: any; teacher: students of their own groups; student: their own. Voided payments show a VOID mark. */
export default async function ReceiptPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER", "STUDENT"]);
  const p = await db.payment.findUnique({ where: { id }, include: { student: { select: { id: true, fullName: true, enrollments: { select: { group: { select: { teacherId: true } } } } } }, receivedBy: { select: { fullName: true } }, allocations: { include: { invoice: { select: { periodStart: true, periodEnd: true, groupId: true } } } } } });
  const teacherIds = p?.student.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x) ?? [];
  if (!p || !can(user, "payment:read", { id: p.studentId, groupTeacherIds: teacherIds })) notFound();
  const [t, f, center, groups] = await Promise.all([getTranslations("rep.receipt"), getFormatter(), getCenterProfile(), db.group.findMany({ where: { id: { in: p.allocations.map((a) => a.invoice.groupId) } }, select: { id: true, name: true } })]);
  const gname = new Map(groups.map((g) => [g.id, g.name]));
  const lang = (["uz", "ru"].includes(locale) ? locale : "en") as "en" | "uz" | "ru";
  const voided = p.status === "VOIDED";
  const row = (k: string, v: string, id?: string) => <div className="flex justify-between gap-4 border-b border-dashed border-black/30 py-1.5"><dt className="text-black/70">{k}</dt><dd className="text-right font-semibold" data-testid={id}>{v}</dd></div>;
  return (
    <main className="mx-auto max-w-[148mm] bg-white p-6 text-black print:p-0" data-testid="receipt-page">
      <style>{`@page{size:A5;margin:8mm}@media print{body{background:#fff!important}.no-print{display:none!important}}`}</style>
      <div className="no-print mb-4 flex justify-end"><PrintButton /></div>
      <div className="relative">
        <PrintHeader center={center} locale={lang} />
        <h1 className="mt-4 text-center text-lg font-bold tracking-wide">{t("title")} <span data-testid="receipt-no">№ {String(p.receiptNo).padStart(6, "0")}</span></h1>
        {voided && <div className="pointer-events-none absolute inset-0 grid place-items-center" aria-hidden><span className="-rotate-12 rounded-lg border-8 border-red-600 px-6 py-2 text-6xl font-black tracking-widest text-red-600/70" data-testid="receipt-void">{t("void")}</span></div>}
        <dl className="mt-3 text-sm">
          {row(t("student"), p.student.fullName, "receipt-student")}
          {row(t("amount"), `${f.number(p.amount)} ${t("currency")}`, "receipt-amount")}
          {row(t("method"), t(`methods.${p.method}` as never))}
          {row(t("date"), f.dateTime(p.paidAt, { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Tashkent" }))}
          {row(t("period"), voided ? "–" : p.allocations.length ? p.allocations.map((a) => `${a.invoice.periodStart} – ${a.invoice.periodEnd}${gname.get(a.invoice.groupId) ? ` (${gname.get(a.invoice.groupId)})` : ""}`).join("; ") : t("prepayment"), "receipt-period")}
          {row(t("receivedBy"), p.receivedBy.fullName)}
          {p.note && !voided && row(t("note"), p.note)}
          {voided && row(t("voidReason"), p.voidReason ?? "–")}
        </dl>
        <p className="mt-6 text-center text-xs text-black/70">{t("thanks", { name: center.name })}</p>
      </div>
    </main>
  );
}
