"use client";

import { Plus, Wallet, PiggyBank } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState, Section } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { ScrollFade } from "@/components/ui/ScrollFade";
import type { StudentBilling } from "@/lib/billing-views";
import { formatDay, timeOfDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { InvoiceChip, MethodLabel, MoneyStat, useMoney } from "./bits";
import { AdjustInvoiceDialog, VoidPaymentDialog } from "./Dialogs";
import { RecordPaymentModal } from "./RecordPaymentModal";

/** Student detail → Payments: balance and credit, invoices with status chips, payment history, record / void / adjust. */
export function StudentPaymentsTab({ studentId, billing, isAdmin, canRecord, today }: { studentId: string; billing: StudentBilling; isAdmin: boolean; canRecord: boolean; today: string }) {
  const t = useTranslations("pay");
  const locale = useLocale();
  const money = useMoney();
  const [open, setOpen] = useState(false);
  const [adjust, setAdjust] = useState<{ id: string; amount: number; originalAmount: number } | null>(null);
  const [voiding, setVoiding] = useState<{ id: string; receiptNo: number; amount: number } | null>(null);
  const b = billing;
  return (
    <div className="space-y-5" data-testid="student-payments">
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-stretch">
        <div className="card flex items-center gap-4 p-5"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-pink/15 text-pink"><Wallet className="h-6 w-6" /></span><div><p className="text-sm font-semibold text-muted">{t("stu.balance")}</p><MoneyStat value={b.totalOutstanding} locale={locale} className="text-3xl" data-testid="stu-balance" />{b.overdueAmount > 0 && <p className="text-sm font-semibold text-[#c22f58] dark:text-pink">{t("st.OVERDUE")}: {money(b.overdueAmount)}</p>}</div></div>
        <div className="card flex items-center gap-4 p-5"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/15 text-primary"><PiggyBank className="h-6 w-6" /></span><div><p className="text-sm font-semibold text-muted">{t("stu.credit")}</p><MoneyStat value={b.credit} locale={locale} className="text-3xl" data-testid="stu-credit" /></div></div>
        {canRecord && <div className="flex items-center"><Button type="button" onClick={() => setOpen(true)} data-testid="record-payment"><Plus className="h-5 w-5" />{t("record.btn")}</Button></div>}
      </div>

      <Section title={t("stu.invoices")}>
        {b.invoices.length === 0 ? <EmptyState compact title={t("stu.noInvoices")} text={t("stu.noInvoicesText")} mood="happy" /> : (
          <>
            <ul className="space-y-3 md:hidden">
              {b.invoices.map((i) => (
                <li key={i.id} className="rounded-2xl bg-surface-2 p-4 ring-1 ring-line" data-testid="invoice-row">
                  <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate font-display font-semibold">{i.groupName}</p><p className="text-sm text-muted">{formatDay(locale, i.periodStart)} – {formatDay(locale, i.periodEnd)}</p></div><InvoiceChip status={i.status} /></div>
                  <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm"><span>{t("stu.due")}: {formatDay(locale, i.dueDate)}</span><span className="font-display font-bold">{money(i.paid)} / {money(i.amount)}</span></div>
                  {i.adjusted && <p className="mt-1 text-xs text-muted">{t("adjust.note", { amount: money(i.originalAmount), reason: i.adjustReason ?? "" })}</p>}
                  {isAdmin && <button type="button" onClick={() => setAdjust({ id: i.id, amount: i.amount, originalAmount: i.originalAmount })} data-testid="adjust-invoice" className="mt-1 rounded-xl px-2 py-1 font-display text-sm font-semibold text-primary hover:bg-primary/10">{t("adjust.btn")}</button>}
                </li>
              ))}
            </ul>
            <ScrollFade className="hidden md:block">
              <table className="w-full min-w-[720px] text-left" data-testid="invoice-table">
                <thead className="font-display text-sm text-muted"><tr><th className="py-2 pr-3">{t("stu.period")}</th><th className="px-3 py-2">{t("stu.due")}</th><th className="px-3 py-2 text-right">{t("stu.amount")}</th><th className="px-3 py-2 text-right">{t("stu.paid")}</th><th className="px-3 py-2">{t("cols.status")}</th><th className="px-3 py-2" /></tr></thead>
                <tbody>
                  {b.invoices.map((i) => (
                    <tr key={i.id} className="border-t border-line/60" data-testid="invoice-row">
                      <td className="py-3 pr-3"><span className="font-semibold">{i.groupName}</span><span className="block text-sm text-muted">{formatDay(locale, i.periodStart)} – {formatDay(locale, i.periodEnd)}</span></td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm">{formatDay(locale, i.dueDate)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-display font-bold">{money(i.amount)}{i.adjusted && <span className="block text-xs font-normal text-muted" title={i.adjustReason ?? ""}>{t("adjust.note", { amount: money(i.originalAmount), reason: i.adjustReason ?? "" })}</span>}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right">{money(i.paid)}</td>
                      <td className="px-3 py-3"><InvoiceChip status={i.status} /></td>
                      <td className="px-3 py-3 text-right">{isAdmin && <button type="button" onClick={() => setAdjust({ id: i.id, amount: i.amount, originalAmount: i.originalAmount })} data-testid="adjust-invoice" className="rounded-xl px-2.5 py-1 font-display text-sm font-semibold text-primary hover:bg-primary/10">{t("adjust.btn")}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollFade>
          </>
        )}
      </Section>

      <Section title={t("stu.history")}>
        {b.payments.length === 0 ? <p className="text-muted">{t("stu.noPayments")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="payment-history">
            {b.payments.map((p) => (
              <li key={p.id} className={cn("flex flex-wrap items-center justify-between gap-2 py-3", p.status === "VOIDED" && "opacity-60")} data-testid="history-row">
                <div className="min-w-0"><p className="font-display font-semibold">№{p.receiptNo} · <span className={p.status === "VOIDED" ? "line-through" : ""}>{money(p.amount)}</span></p><p className="text-sm text-muted"><MethodLabel method={p.method} /> · {formatDay(locale, p.paidAt)} {timeOfDay(p.paidAt)} · {p.receivedBy}{p.note ? ` · ${p.note}` : ""}</p>{p.voidReason && <p className="text-sm font-semibold text-[#c22f58] dark:text-pink">{t("void.voidedWhy", { reason: p.voidReason })}</p>}</div>
                <div className="flex items-center gap-2"><span data-grow className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", p.status === "VOIDED" ? "bg-pink/15 text-[#c22f58] dark:text-pink" : "bg-mint/20 text-[#058a68] dark:text-mint")}>{t(`pstatus.${p.status as "ACTIVE" | "VOIDED"}`)}</span>
                  {isAdmin && p.status === "ACTIVE" && <button type="button" onClick={() => setVoiding({ id: p.id, receiptNo: p.receiptNo, amount: p.amount })} data-testid="void-payment" className="rounded-xl px-2.5 py-1 font-display text-sm font-semibold text-pink hover:bg-pink/10">{t("void.btn")}</button>}</div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <RecordPaymentModal open={open} onClose={() => setOpen(false)} studentId={studentId} today={today} />
      <AdjustInvoiceDialog invoice={adjust} onClose={() => setAdjust(null)} />
      <VoidPaymentDialog payment={voiding} onClose={() => setVoiding(null)} />
    </div>
  );
}
