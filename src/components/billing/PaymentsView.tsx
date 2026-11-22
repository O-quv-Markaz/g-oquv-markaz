"use client";

import { Plus, Printer, ReceiptText } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox, useUrlFilters } from "@/components/admin/common";
import { TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { Link } from "@/i18n/navigation";
import type { PaymentListRow } from "@/lib/billing-views";
import { formatDay, timeOfDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { MethodLabel, MoneyStat, useMoney } from "./bits";
import { VoidPaymentDialog } from "./Dialogs";
import { RecordPaymentModal } from "./RecordPaymentModal";

export interface PaymentsViewProps {
  rows: PaymentListRow[]; total: number; page: number; pages: number; totals: { collected: number; count: number; voided: number };
  groups: { id: string; name: string }[]; receivers: { id: string; fullName: string }[];
  canRecord: boolean; canVoid: boolean; today: string; filtered: boolean;
}

export function PaymentsView({ rows, total, page, pages, totals, groups, receivers, canRecord, canVoid, today, filtered }: PaymentsViewProps) {
  const t = useTranslations("pay");
  const locale = useLocale();
  const money = useMoney();
  const { params, set, pending } = useUrlFilters();
  const [open, setOpen] = useState(false);
  const [voiding, setVoiding] = useState<{ id: string; receiptNo: number; amount: number } | null>(null);

  const record = canRecord ? <Button type="button" onClick={() => setOpen(true)} data-testid="record-payment"><Plus className="h-5 w-5" />{t("record.btn")}</Button> : null;
  const statusBadge = (s: string, reason: string | null) => s === "VOIDED"
    ? <span data-grow title={reason ?? ""} className="inline-flex rounded-full bg-pink/15 px-2.5 py-0.5 text-xs font-bold text-[#c22f58] dark:text-pink">{t("pstatus.VOIDED")}</span>
    : <span data-grow className="inline-flex rounded-full bg-mint/20 px-2.5 py-0.5 text-xs font-bold text-[#058a68] dark:text-mint">{t("pstatus.ACTIVE")}</span>;
  const receiptLink = (r: { id: string; receiptNo: number }) => <a href={`/${locale}/print/receipt/${r.id}`} target="_blank" rel="noopener" data-testid="print-receipt" aria-label={`${t("printReceipt")} №${r.receiptNo}`} title={t("printReceipt")} className="mr-1 inline-flex items-center gap-1 rounded-xl px-2.5 py-1 font-display text-sm font-semibold text-primary hover:bg-primary/10"><Printer className="h-4 w-4" aria-hidden />{t("printReceipt")}</a>;
  const voidBtn = (r: PaymentListRow) => canVoid && r.status === "ACTIVE" ? (
    <button type="button" onClick={() => setVoiding({ id: r.id, receiptNo: r.receiptNo, amount: r.amount })} data-testid="void-payment" className="rounded-xl px-2.5 py-1 font-display text-sm font-semibold text-pink hover:bg-pink/10">{t("void.btn")}</button>) : null;

  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<div className="flex flex-wrap gap-2">{record}<ExportMenu kind="payments" /></div>} />
      {!canRecord && <p className="mb-4 rounded-2xl bg-sun/20 px-4 py-3 text-sm font-semibold" data-testid="record-off">{t("record.teacherOff")}</p>}

      <div className="mb-4 grid gap-3 sm:grid-cols-3" data-testid="pay-totals">
        <div className="card p-4"><p className="text-sm font-semibold text-muted">{t("totals.collected")}</p><MoneyStat value={totals.collected} locale={locale} className="text-3xl" data-testid="total-collected" /></div>
        <div className="card p-4"><p className="text-sm font-semibold text-muted">{t("totals.count", { n: totals.count })}</p><p className="font-display text-3xl font-bold">{totals.count}</p></div>
        <div className="card p-4"><p className="text-sm font-semibold text-muted">{t("totals.voided", { n: totals.voided })}</p><p className="font-display text-3xl font-bold">{totals.voided}</p></div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox placeholder={t("filters.search")} />
        <label className="flex items-center gap-2 text-sm font-semibold text-muted">{t("filters.from")}<TextInput type="date" max={today} value={params.get("from") ?? ""} onChange={(e) => set({ from: e.target.value || undefined })} className="!w-auto !bg-surface !py-3 shadow-soft" data-testid="f-from" /></label>
        <label className="flex items-center gap-2 text-sm font-semibold text-muted">{t("filters.to")}<TextInput type="date" max={today} value={params.get("to") ?? ""} onChange={(e) => set({ to: e.target.value || undefined })} className="!w-auto !bg-surface !py-3 shadow-soft" data-testid="f-to" /></label>
        <FilterSelect param="method" label={t("filters.method")} options={[{ value: "", label: t("filters.allMethods") }, ...(["CASH", "CARD", "BANK_TRANSFER", "OTHER"] as const).map((m) => ({ value: m, label: t(`methods.${m}`) }))]} />
        <FilterSelect param="group" label={t("filters.group")} options={[{ value: "", label: t("filters.allGroups") }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
        {receivers.length > 1 && <FilterSelect param="by" label={t("filters.receiver")} options={[{ value: "", label: t("filters.allReceivers") }, ...receivers.map((r) => ({ value: r.id, label: r.fullName }))]} />}
        <FilterSelect param="status" label={t("filters.status")} options={[{ value: "", label: t("filters.allStatuses") }, { value: "ACTIVE", label: t("pstatus.ACTIVE") }, { value: "VOIDED", label: t("pstatus.VOIDED") }]} />
        <ClearFilters />
      </div>

      <div className={pending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {rows.length === 0 ? (
          <EmptyState title={filtered ? t("empty.noMatch") : t("empty.title")} text={filtered ? undefined : t("empty.text")} action={!filtered ? record : undefined} />
        ) : (
          <>
            <ul className="space-y-3 md:hidden" data-testid="pay-cards">
              {rows.map((r) => (
                <li key={r.id} className={cn("card p-4", r.status === "VOIDED" && "opacity-70")} data-testid="pay-row">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><Link href={`/admin/students/${r.studentId}?tab=payments`} className="block truncate font-display font-semibold hover:text-primary">{r.studentName}</Link><p className="truncate text-sm text-muted">{r.groups.join(", ") || "—"}</p></div>
                    <p className={cn("shrink-0 font-display text-xl font-bold", r.status === "VOIDED" && "line-through")}>{money(r.amount)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted"><span>№{r.receiptNo}</span><span>{formatDay(locale, r.paidAt)} {timeOfDay(r.paidAt)}</span><span><MethodLabel method={r.method} /></span>{statusBadge(r.status, r.voidReason)}</div>
                  {r.voidReason && <p className="mt-1 text-sm text-muted">{t("void.voidedWhy", { reason: r.voidReason })}</p>}
                  <div className="mt-1 flex items-center justify-between text-sm text-muted"><span>{r.receivedBy}</span>{receiptLink(r)}{voidBtn(r)}</div>
                </li>
              ))}
            </ul>
            <ScrollFade className="card hidden overflow-hidden md:block">
              <table className="w-full min-w-[820px] text-left" data-testid="pay-table">
                <thead className="bg-surface-2 font-display text-sm text-muted"><tr><th className="px-4 py-3">{t("cols.receipt")}</th><th className="px-3 py-3">{t("cols.date")}</th><th className="px-3 py-3">{t("cols.student")}</th><th className="px-3 py-3 text-right">{t("cols.amount")}</th><th className="px-3 py-3">{t("cols.method")}</th><th className="px-3 py-3">{t("cols.by")}</th><th className="px-3 py-3">{t("cols.status")}</th><th className="px-3 py-3" /></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className={cn("border-t border-line/60", r.status === "VOIDED" && "opacity-60")} data-testid="pay-row">
                      <td className="px-4 py-3 font-display font-semibold">№{r.receiptNo}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm">{formatDay(locale, r.paidAt)}<span className="block text-muted">{timeOfDay(r.paidAt)}</span></td>
                      <td className="px-3 py-3"><Link href={`/admin/students/${r.studentId}?tab=payments`} className="font-semibold hover:text-primary">{r.studentName}</Link><span className="block max-w-56 truncate text-sm text-muted">{r.groups.join(", ") || "—"}</span></td>
                      <td className={cn("whitespace-nowrap px-3 py-3 text-right font-display font-bold", r.status === "VOIDED" && "line-through")}>{money(r.amount)}</td>
                      <td className="px-3 py-3 text-sm"><MethodLabel method={r.method} />{r.note && <span className="block max-w-40 truncate text-muted" title={r.note}>{r.note}</span>}</td>
                      <td className="px-3 py-3 text-sm">{r.receivedBy}</td>
                      <td className="px-3 py-3">{statusBadge(r.status, r.voidReason)}{r.voidReason && <span className="block max-w-44 truncate text-xs text-muted" title={r.voidReason}>{r.voidReason}</span>}</td>
                      <td className="px-3 py-3 text-right">{receiptLink(r)}{voidBtn(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollFade>
            <Pagination page={page} pages={pages} total={total} />
          </>
        )}
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-muted" data-testid="pay-soon">
        <ReceiptText className="h-4 w-4" aria-hidden /><span className="font-display font-semibold">{t("soon.title")}:</span>
        {(["online", "discounts", "expenses", "freeze"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 shadow-soft">{t(`soon.${k}`)}<ComingSoon /></span>)}
      </div>

      <RecordPaymentModal open={open} onClose={() => setOpen(false)} today={today} />
      <VoidPaymentDialog payment={voiding} onClose={() => setVoiding(null)} />
    </>
  );
}
