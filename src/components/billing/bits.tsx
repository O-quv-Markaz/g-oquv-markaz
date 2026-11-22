"use client";

import { useLocale, useTranslations } from "next-intl";
import { CURRENCY, formatMoney, type InvoiceStatus } from "@/lib/billing-core";
import { cn } from "@/lib/utils";

/** Money in the current language: 450 000 soʻm / UZS / сум. */
export function useMoney() {
  const locale = useLocale();
  return (n: number) => formatMoney(n, locale);
}

const tone: Record<InvoiceStatus, string> = {
  PAID: "bg-mint/20 text-[#058a68] dark:text-mint",
  PARTIAL: "bg-primary/15 text-primary",
  UNPAID: "bg-line text-muted",
  DUE_SOON: "bg-sun/35 text-[#8a6100] dark:text-sun",
  OVERDUE: "bg-pink/15 text-[#c22f58] dark:text-pink",
};
export function InvoiceChip({ status, className }: { status: InvoiceStatus; className?: string }) {
  const t = useTranslations("pay.st");
  return <span data-grow data-testid={`chip-${status}`} className={cn("inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-bold", tone[status], className)}>{t(status)}</span>;
}

export function MethodLabel({ method }: { method: string }) {
  const t = useTranslations("pay.methods");
  return <>{t(method as never)}</>;
}

/** "5 days overdue" / "in 3 days" / "due today" for a debtor or invoice row. */
export function useWhen() {
  const t = useTranslations("pay.deb");
  return (daysLate: number, daysLeft: number) =>
    daysLate > 0 ? (daysLate === 1 ? t("late1") : t("late", { n: daysLate })) : daysLeft === 0 ? t("today") : daysLeft === 1 ? t("left1") : t("left", { n: daysLeft });
}

export const todayInputMax = (today: string) => today;

/** A big amount: the number never breaks, the currency sits next to it and may wrap (fits 360 px tiles). */
export function MoneyStat({ value, locale, className, ...rest }: { value: number; locale: string; className?: string; "data-testid"?: string }) {
  return (
    <span className="block" {...rest}>
      <span className={cn("whitespace-nowrap font-display font-bold", className)}>{formatMoney(value, locale, false)}</span>{" "}
      <span className="text-sm font-semibold text-muted">{CURRENCY[locale] ?? CURRENCY.en}</span>
    </span>
  );
}
