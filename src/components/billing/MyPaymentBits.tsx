import { CalendarClock, CreditCard, HeartHandshake, PiggyBank, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { formatMoney } from "@/lib/billing-core";
import type { InvoiceRow, StudentBilling } from "@/lib/billing-views";
import { formatDay } from "@/lib/weekday";
import { InvoiceChip, MoneyStat } from "./bits";

/** A polite, non-shaming reminder: only when an invoice is due soon or overdue. */
export async function PaymentBanner({ next, locale }: { next: InvoiceRow | null; locale: string }) {
  if (!next || (next.status !== "DUE_SOON" && next.status !== "OVERDUE")) return null;
  const t = await getTranslations("pay.my");
  const text = t(next.status === "OVERDUE" ? "bannerOverdue" : "bannerSoon", { amount: formatMoney(next.outstanding, locale), date: formatDay(locale, next.dueDate) });
  return (
    <div role="status" data-testid="pay-banner" data-status={next.status} className="flex items-start gap-3 rounded-3xl bg-sun/25 px-5 py-4 ring-1 ring-sun/60">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-sun text-deep shadow-clay"><HeartHandshake className="h-5 w-5" /></span>
      <p className="min-w-0 flex-1 font-semibold leading-snug">{text}</p>
      <Link href="/payments" className="shrink-0 font-display text-sm font-bold text-primary underline-offset-4 hover:underline">{t("cardOpen")}</Link>
    </div>
  );
}

/** Dashboard "Payment" card. */
export async function PaymentCard({ billing, locale }: { billing: StudentBilling; locale: string }) {
  const t = await getTranslations("pay.my");
  const n = billing.next;
  return (
    <TiltCard className="card p-6" >
      <div data-testid="pay-card">
        <div className="flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-xl font-semibold"><CreditCard className="h-5 w-5 text-primary" />{t("card")}</h2>{n && <InvoiceChip status={n.status} />}</div>
        {n ? (
          <div className="mt-3"><p className="text-sm font-semibold text-muted">{t("next")}</p><p><MoneyStat value={n.outstanding} locale={locale} className="text-3xl" data-testid="pay-next-amount" /></p><p className="flex items-center gap-1.5 text-muted"><CalendarClock className="h-4 w-4" />{t(n.status === "OVERDUE" ? "overdueSince" : "dueOn", { date: formatDay(locale, n.dueDate) })}</p></div>
        ) : <p className="mt-3 font-semibold text-[#058a68] dark:text-mint" data-testid="pay-allpaid">{t("allPaid")}</p>}
        {billing.credit > 0 && <p className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-primary"><PiggyBank className="h-4 w-4" />{t("credit")}: {formatMoney(billing.credit, locale)}</p>}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Link href="/payments" className="font-display text-sm font-semibold text-primary underline-offset-4 hover:underline">{t("cardOpen")}</Link>
          <span aria-disabled className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-1.5 text-sm font-semibold opacity-80 ring-1 ring-line">{t("online")}<ComingSoon /></span>
        </div>
      </div>
    </TiltCard>
  );
}

/** The "My payments" page body. */
export async function MyPayments({ billing, locale }: { billing: StudentBilling; locale: string }) {
  const t = await getTranslations("pay.my");
  const tp = await getTranslations("pay");
  const m = (n: number) => formatMoney(n, locale);
  const active = billing.payments.filter((p) => p.status === "ACTIVE");
  const n = billing.next;
  return (
    <div className="space-y-5" data-testid="my-payments">
      <div className="mb-1"><h1 className="text-3xl font-bold sm:text-4xl">{t("title")}</h1><p className="mt-1 text-muted">{t("subtitle")}</p></div>
      <PaymentBanner next={n} locale={locale} />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card p-5 md:col-span-1">
          <p className="flex items-center gap-2 text-sm font-semibold text-muted"><CalendarClock className="h-4 w-4" />{t("next")}</p>
          {n ? (<><p className="mt-1"><MoneyStat value={n.outstanding} locale={locale} className="text-3xl" data-testid="next-amount" /></p><p className="text-muted">{t(n.status === "OVERDUE" ? "overdueSince" : "dueOn", { date: formatDay(locale, n.dueDate) })}</p><div className="mt-2"><InvoiceChip status={n.status} /></div></>) : <p className="mt-2 font-semibold text-[#058a68] dark:text-mint" data-testid="all-paid">{t("allPaid")}</p>}
          <span aria-disabled className="mt-4 inline-flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2 font-display text-sm font-semibold opacity-80 ring-1 ring-line">{t("online")}<ComingSoon /></span>
        </div>
        <div className="card p-5"><p className="flex items-center gap-2 text-sm font-semibold text-muted"><Wallet className="h-4 w-4" />{t("balance")}</p><p className="mt-1"><MoneyStat value={billing.totalOutstanding} locale={locale} className="text-3xl" data-testid="my-balance" /></p></div>
        <div className="card p-5"><p className="flex items-center gap-2 text-sm font-semibold text-muted"><PiggyBank className="h-4 w-4" />{t("credit")}</p><p className="mt-1"><MoneyStat value={billing.credit} locale={locale} className="text-3xl" data-testid="my-credit" /></p></div>
      </div>
      <section className="card p-5 sm:p-6"><h2 className="mb-3 text-xl font-semibold">{t("invoices")}</h2>
        {billing.invoices.length === 0 ? <p className="text-muted">{tp("stu.noInvoicesText")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="my-invoices">{billing.invoices.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div className="min-w-0"><p className="font-display font-semibold">{i.groupName}</p><p className="text-sm text-muted">{formatDay(locale, i.periodStart)} – {formatDay(locale, i.periodEnd)}</p></div><div className="flex items-center gap-3"><span className="font-display font-bold">{m(i.paid)} / {m(i.amount)}</span><InvoiceChip status={i.status} /></div></li>))}</ul>)}
      </section>
      <section className="card p-5 sm:p-6"><h2 className="mb-3 text-xl font-semibold">{t("history")}</h2>
        {active.length === 0 ? <p className="text-muted">{tp("stu.noPayments")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="my-history">{active.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="font-display font-semibold">{m(p.amount)}</p><p className="text-sm text-muted">{formatDay(locale, p.paidAt)} · {tp(`methods.${p.method as "CASH"}`)} · {t("receipt", { n: p.receiptNo })}</p></div></li>))}</ul>)}
      </section>
    </div>
  );
}
