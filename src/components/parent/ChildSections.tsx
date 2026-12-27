import { CalendarClock, CheckCircle2, CircleAlert, Trophy } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/admin/common";
import { InvoiceChip, MoneyStat } from "@/components/billing/bits";
import { StudentHomeworkList, type StudentItem } from "@/components/homework/StudentHomeworkList";
import { HomeworkProgressCard } from "@/components/homework/HomeworkProgressCard";
import { formatMoney } from "@/lib/billing-core";
import type { StudentBilling } from "@/lib/billing-views";
import type { DayItem, StudentAttendanceData } from "@/lib/attendance-types";
import type { ChildProgress } from "@/lib/parent-views";
import { formatDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";

export const monthPercent = (t: StudentAttendanceData["totals"]) => (t.present + t.absent === 0 ? null : Math.round((t.present / (t.present + t.absent)) * 100));

function Tile({ label, value, tone, testid }: { label: string; value: React.ReactNode; tone?: string; testid?: string }) {
  return <div className="card p-4 text-center" data-testid={testid}><p className={cn("font-display text-3xl font-bold", tone)}>{value}</p><p className="mt-1 text-sm text-muted">{label}</p></div>;
}

/** The first screen of a child: attendance this month, work to hand in, debt yes/no and the next due date. */
export async function Overview({ att, hwTodo, hwWaiting, billing, locale }: { att: StudentAttendanceData; hwTodo: number; hwWaiting: number; billing: StudentBilling; locale: string }) {
  const t = await getTranslations("par.overview");
  const pct = monthPercent(att.totals);
  const debt = billing.totalOutstanding > 0;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile testid="ov-att" label={t("attendance")} value={pct === null ? "–" : `${pct}%`} />
        <Tile testid="ov-absent" label={t("absentLate", { absent: att.totals.absent, late: att.totals.late })} value={att.totals.absent} tone={att.totals.absent ? "text-pink" : undefined} />
        <Tile testid="ov-hw" label={t("hwTodo")} value={hwTodo} tone={hwTodo ? "text-coral" : undefined} />
        <Tile testid="ov-debt" label={t("payment")} value={debt ? t("debtYes") : t("debtNo")} tone={debt ? "text-pink" : "text-[#058a68] dark:text-mint"} />
      </div>
      {hwWaiting > 0 && <p className="text-sm text-muted">{t("hwWaiting", { n: hwWaiting })}</p>}
      {billing.next && (
        <p className="flex items-center gap-2 text-sm font-semibold"><CalendarClock className="h-4 w-4 text-primary" />{t("nextDue", { amount: formatMoney(billing.next.outstanding, locale), date: formatDay(locale, billing.next.dueDate) })}</p>
      )}
    </div>
  );
}

/** Absent and late days of the month, newest first (the calendar itself is the shared read-only view). */
export async function AttendanceIssues({ days, locale }: { days: Record<string, DayItem[]>; locale: string }) {
  const t = await getTranslations("par.att");
  const rows = Object.entries(days).flatMap(([date, items]) => items.filter((i) => i.status === "ABSENT" || (i.status === "PRESENT" && i.late > 0)).map((i) => ({ date, i }))).sort((a, b) => b.date.localeCompare(a.date));
  return (
    <section className="card p-5" data-testid="att-issues">
      <h2 className="mb-2 text-lg font-semibold">{t("issues")}</h2>
      {rows.length === 0 ? <p className="flex items-center gap-2 font-semibold text-[#058a68] dark:text-mint"><CheckCircle2 className="h-5 w-5" />{t("none")}</p> : (
        <ul className="divide-y divide-line/70">
          {rows.map(({ date, i }, k) => (
            <li key={`${date}-${k}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-display font-semibold">{formatDay(locale, date)} · {i.startTime}</span>
              <span className="text-sm text-muted">{i.groupName}</span>
              <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", i.status === "ABSENT" ? "bg-pink/15 text-[#c22f58] dark:text-pink" : "bg-sun/35 text-[#8a6100] dark:text-sun")}>{i.status === "ABSENT" ? t("absent") : t("late", { n: i.late })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export async function Homework({ items, now, childId }: { items: StudentItem[]; now: string; childId: string }) {
  const t = await getTranslations("par.hw");
  return (<div className="space-y-3"><p className="text-sm text-muted">{t("readOnly")}</p><StudentHomeworkList items={items} now={now} hrefBase={`/parent/${childId}/homework`} /></div>);
}

export async function Progress({ p }: { p: ChildProgress }) {
  const t = await getTranslations("par.progress");
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Tile testid="pr-level" label={t("level")} value={p.xp.level} />
        <Tile testid="pr-xp" label="XP" value={p.xp.totalXp} />
        <Tile testid="pr-quiz" label={t("quizAvg")} value={p.quizAverage === null ? "–" : `${p.quizAverage}%`} />
      </div>
      <HomeworkProgressCard p={p.homework} />
      <section className="card p-5">
        <h2 className="mb-2 flex items-center gap-2 text-lg font-semibold"><Trophy className="h-5 w-5 text-primary" />{t("tests")}</h2>
        {p.quizzes.length === 0 ? <p className="text-muted">{t("noTests")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="pr-tests">
            {p.quizzes.map((q) => (
              <li key={q.id} className="flex items-center justify-between gap-3 py-2"><span className="min-w-0 truncate font-semibold">{q.title}</span><span className={cn("font-display font-bold", q.passed ? "text-[#058a68] dark:text-mint" : "text-pink")}>{q.percent}%</span></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

/** Only THIS child's debt and payments (the billing loader is keyed by the authorized child id). */
export async function Payments({ billing, locale }: { billing: StudentBilling; locale: string }) {
  const t = await getTranslations("par.pay");
  const tp = await getTranslations("pay");
  const debt = billing.totalOutstanding > 0;
  const last = billing.payments.filter((p) => p.status === "ACTIVE").slice(0, 5);
  return (
    <div className="space-y-4" data-testid="par-payments">
      <div className={cn("card flex items-center gap-3 p-5", debt ? "ring-2 ring-pink/40" : "ring-2 ring-mint/40")} data-testid="par-debt" data-debt={debt ? "yes" : "no"}>
        {debt ? <CircleAlert className="h-8 w-8 shrink-0 text-pink" /> : <CheckCircle2 className="h-8 w-8 shrink-0 text-[#058a68] dark:text-mint" />}
        <div className="min-w-0"><p className="font-display text-xl font-bold">{debt ? t("debtYes") : t("debtNo")}</p>{debt && <p className="text-muted"><MoneyStat value={billing.totalOutstanding} locale={locale} className="text-lg" />{billing.overdueAmount > 0 && ` · ${t("overdue", { amount: formatMoney(billing.overdueAmount, locale) })}`}</p>}</div>
      </div>
      {billing.next && <p className="flex items-center gap-2 font-semibold"><CalendarClock className="h-5 w-5 text-primary" />{t("nextDue", { amount: formatMoney(billing.next.outstanding, locale), date: formatDay(locale, billing.next.dueDate) })}</p>}
      <section className="card p-5"><h2 className="mb-2 text-lg font-semibold">{t("invoices")}</h2>
        {billing.invoices.length === 0 ? <p className="text-muted">{tp("stu.noInvoicesText")}</p> : (
          <ul className="divide-y divide-line/70">{billing.invoices.slice(0, 6).map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><div className="min-w-0"><p className="font-display font-semibold">{i.groupName}</p><p className="text-sm text-muted">{formatDay(locale, i.periodStart)} – {formatDay(locale, i.periodEnd)}</p></div><div className="flex items-center gap-2"><span className="font-semibold">{formatMoney(i.amount, locale)}</span><InvoiceChip status={i.status} /></div></li>
          ))}</ul>
        )}
      </section>
      <section className="card p-5"><h2 className="mb-2 text-lg font-semibold">{t("last")}</h2>
        {last.length === 0 ? <p className="text-muted">{tp("stu.noPayments")}</p> : (
          <ul className="divide-y divide-line/70" data-testid="par-last-payments">{last.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span className="font-display font-semibold">{formatMoney(p.amount, locale)}</span><span className="text-sm text-muted">{formatDay(locale, p.paidAt)} · {tp(`methods.${p.method}` as never)}</span></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}

export function NothingYet({ title, text }: { title: string; text?: string }) {
  return <EmptyState title={title} text={text} mood="happy" compact />;
}
