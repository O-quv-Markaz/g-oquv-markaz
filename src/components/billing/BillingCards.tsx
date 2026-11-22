import { AlertCircle, CalendarClock, HandCoins, Target, Wallet } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Section } from "@/components/admin/common";
import { Item, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { BillingSummary } from "@/lib/billing-views";
import { MoneyStat } from "./bits";
import { MonthlyChart } from "./MonthlyChartLazy";

/** Real billing numbers for the admin / teacher dashboards (a teacher's data is already limited to their own groups). */
export async function BillingCards({ summary, locale }: { summary: BillingSummary; locale: string }) {
  const t = await getTranslations("pay.dash");
  const hasData = summary.series.some((s) => s.expected > 0 || s.collected > 0);
  const cards = [
    { k: "collected", Icon: Wallet, tone: "bg-mint/25 text-[#058a68] dark:text-mint", v: summary.collected, money: true, href: "/admin/payments" },
    { k: "expected", Icon: Target, tone: "bg-sun/30 text-[#8a6100] dark:text-sun", v: summary.expected, money: true },
    { k: "debt", Icon: HandCoins, tone: "bg-pink/15 text-pink", v: summary.debt, money: true, href: "/admin/debtors" },
    { k: "debtors", Icon: AlertCircle, tone: "bg-coral/20 text-[#b24a22] dark:text-coral", v: summary.debtors, href: "/admin/debtors" },
    { k: "dueSoon", Icon: CalendarClock, tone: "bg-primary/15 text-primary", v: summary.dueSoon, href: "/admin/debtors?bucket=dueSoon" },
  ] as const;
  return (
    <div className="space-y-4" data-testid="billing-cards">
      <Stagger gap={0.06} className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        {cards.map(({ k, Icon, tone, v, ...rest }) => {
          const href = "href" in rest ? rest.href : undefined;
          const isMoney = "money" in rest;
          const body = (
            <TiltCard className="card h-full p-5">
              <span className={`grid h-11 w-11 place-items-center rounded-2xl ${tone}`}><Icon className="h-5 w-5" /></span>
              <p className="mt-3" data-testid={`bill-${k}`}>{isMoney ? <MoneyStat value={v} locale={locale} className="text-2xl sm:text-3xl" /> : <span className="font-display text-2xl font-bold sm:text-3xl">{v}</span>}</p>
              <p className="text-sm font-semibold text-muted">{t(k)}</p>
            </TiltCard>
          );
          return <Item key={k}>{href ? <Link href={href} className="block h-full">{body}</Link> : body}</Item>;
        })}
      </Stagger>
      <Section title={t("chart")}>{hasData ? <MonthlyChart series={summary.series} /> : <p className="text-muted">{t("empty")}</p>}</Section>
    </div>
  );
}
