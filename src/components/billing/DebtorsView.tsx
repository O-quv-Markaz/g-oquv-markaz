"use client";

import { AlertCircle, CalendarClock, CheckCircle2, Phone, Plus, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState, FilterSelect, PageHeader, useUrlFilters } from "@/components/admin/common";
import { Button } from "@/components/ui/Button";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber } from "@/components/ui/motion";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { Link } from "@/i18n/navigation";
import type { DebtorBucket, DebtorRow, DebtorsData } from "@/lib/billing-views";
import { formatUzPhone } from "@/lib/phone";
import { formatDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { MoneyStat, useMoney, useWhen } from "./bits";
import { RecordPaymentModal } from "./RecordPaymentModal";

const BUCKETS: DebtorBucket[] = ["overdue", "dueSoon", "paidMonth", "all"];
const EMPTY: Record<DebtorBucket, [string, string?]> = { overdue: ["emptyOverdue", "emptyOverdueText"], dueSoon: ["emptyDue", "emptyDueText"], paidMonth: ["emptyPaid"], all: ["emptyAll", "emptyAllText"] };

function Phones({ r }: { r: DebtorRow }) {
  const t = useTranslations("pay.deb");
  const one = (label: string, phone: string) => (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <a href={`tel:${phone}`} aria-label={`${t("call")}: ${formatUzPhone(phone)}`} data-testid="call-link" className="inline-flex items-center gap-1.5 whitespace-nowrap font-semibold text-primary hover:underline"><Phone className="h-3.5 w-3.5" />{formatUzPhone(phone)}</a>
      <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(phone); } catch { /* blocked */ } toast.success(t("copied")); }} className="rounded-lg px-1.5 py-0.5 text-xs font-bold text-muted hover:bg-primary/10 hover:text-primary" aria-label={`${t("copy")} (${label})`}>{t("copy")}</button>
    </span>
  );
  return <div className="space-y-1 text-sm">{one(t("phone"), r.phone)}{r.guardianPhone && <div className="flex flex-wrap items-center gap-x-2"><span className="text-xs text-muted">{t("guardian")}:</span>{one(t("guardian"), r.guardianPhone)}</div>}</div>;
}

export function DebtorsView({ data, groups, canRecord, today }: { data: DebtorsData; groups: { id: string; name: string }[]; canRecord: boolean; today: string }) {
  const t = useTranslations("pay.deb");
  const tp = useTranslations("pay");
  const locale = useLocale();
  const money = useMoney();
  const when = useWhen();
  const { set, pending } = useUrlFilters();
  const [payFor, setPayFor] = useState<string | null>(null);
  const bucket = data.bucket;
  const tiles = [
    { k: "totalDebt", Icon: Wallet, tone: "bg-pink/15 text-pink", v: data.totals.totalDebt, money: true, target: "overdue" as const },
    { k: "debtors", Icon: AlertCircle, tone: "bg-coral/20 text-[#b24a22] dark:text-coral", v: data.totals.debtors, target: "overdue" as const },
    { k: "dueSoonN", Icon: CalendarClock, tone: "bg-sun/30 text-[#8a6100] dark:text-sun", v: data.totals.dueSoon, target: "dueSoon" as const },
    { k: "paidN", Icon: CheckCircle2, tone: "bg-mint/25 text-[#058a68] dark:text-mint", v: data.totals.paidMonth, target: "paidMonth" as const },
  ];
  const record = (id: string) => canRecord ? <Button type="button" onClick={() => setPayFor(id)} data-testid="debtor-pay" className="!whitespace-nowrap !px-4 !py-2 !text-sm"><Plus className="h-4 w-4" />{t("record")}</Button> : null;
  const state = (r: DebtorRow) => bucket === "paidMonth"
    ? <span className="font-semibold text-[#058a68] dark:text-mint">{r.lastPaymentAt ? t("paidOn", { date: formatDay(locale, r.lastPaymentAt) }) : "—"}</span>
    : <span className={cn("font-semibold", r.daysLate > 0 && "text-[#c22f58] dark:text-pink")}>{when(r.daysLate, r.daysLeft)}</span>;

  return (
    <>
      <PageHeader title={tp("debtorsTitle")} subtitle={tp("debtorsSubtitle")}
        actions={<div className="flex flex-wrap gap-2" data-testid="remind-soon">{(["remindSms", "remindTg"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-2 rounded-2xl bg-surface px-4 py-2.5 font-display font-semibold opacity-80 shadow-soft">{t(k)}<ComingSoon /></span>)}</div>} />

      <ExportMenu kind="debtors" extra={{ bucket }} className="mb-4" />
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="debtor-totals">
        {tiles.map(({ k, Icon, tone, v, money: isMoney, target }) => (
          <button key={k} type="button" onClick={() => set({ bucket: target })} className="card p-4 text-left transition-shadow hover:shadow-lift" data-testid={`tile-${k}`}>
            <span className={cn("grid h-10 w-10 place-items-center rounded-2xl", tone)}><Icon className="h-5 w-5" /></span>
            <p className="mt-2" data-testid={`val-${k}`}>{isMoney ? <MoneyStat value={v} locale={locale} className="text-2xl sm:text-3xl" /> : <AnimatedNumber value={v} className="font-display text-2xl font-bold sm:text-3xl" />}</p>
            <p className="text-sm font-semibold text-muted">{t(k)}</p>
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <ScrollFade className="min-w-0 rounded-3xl bg-surface shadow-soft">
          <div className="flex w-max min-w-full gap-1 p-1.5" role="tablist">
            {BUCKETS.map((b) => (
              <button key={b} type="button" role="tab" aria-selected={bucket === b} data-testid={`bucket-${b}`} onClick={() => set({ bucket: b === "overdue" ? undefined : b })}
                className={cn("flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 font-display font-semibold transition-colors", bucket === b ? "bg-primary text-white shadow-clay" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                {t(`tabs.${b}`)}<span className={cn("rounded-full px-2 text-xs", bucket === b ? "bg-white/25" : "bg-line")}>{data.counts[b]}</span>
              </button>
            ))}
          </div>
        </ScrollFade>
        <FilterSelect param="group" label={tp("filters.group")} options={[{ value: "", label: tp("filters.allGroups") }, ...groups.map((g) => ({ value: g.id, label: g.name }))]} />
      </div>

      <div className={pending ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {data.rows.length === 0 ? (
          <EmptyState title={t(EMPTY[bucket][0] as never)} text={EMPTY[bucket][1] ? t(EMPTY[bucket][1] as never) : undefined} mood="happy" />
        ) : (
          <>
            <ul className="space-y-3 md:hidden" data-testid="debtor-cards">
              {data.rows.map((r) => (
                <li key={r.studentId} className="card p-4" data-testid="debtor-row">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0"><Link href={`/admin/students/${r.studentId}?tab=payments`} className="block truncate font-display text-lg font-semibold hover:text-primary">{r.fullName}</Link><p className="truncate text-sm text-muted">{r.groups.join(", ")}</p></div>
                    <p className="shrink-0 font-display text-xl font-bold">{money(r.amount)}</p>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"><span className="text-muted">{t("dueDate")}: {formatDay(locale, r.dueDate)}</span>{state(r)}</div>
                  <p className="mt-1 text-sm text-muted">{t("last")}: {r.lastPaymentAt ? formatDay(locale, r.lastPaymentAt) : t("never")}</p>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><Phones r={r} />{record(r.studentId)}</div>
                </li>
              ))}
            </ul>
            <ScrollFade className="card hidden overflow-hidden md:block">
              <table className="w-full min-w-[900px] text-left" data-testid="debtor-table">
                <thead className="bg-surface-2 font-display text-sm text-muted"><tr><th className="px-4 py-3">{t("student")}</th><th className="px-3 py-3">{t("group")}</th><th className="px-3 py-3 text-right">{t("due")}</th><th className="px-3 py-3">{t("dueDate")}</th><th className="px-3 py-3">{t("when")}</th><th className="px-3 py-3">{t("last")}</th><th className="px-3 py-3">{t("phone")}</th><th className="px-3 py-3" /></tr></thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.studentId} className="border-t border-line/60" data-testid="debtor-row">
                      <td className="px-4 py-3"><Link href={`/admin/students/${r.studentId}?tab=payments`} className="font-display font-semibold hover:text-primary">{r.fullName}</Link></td>
                      <td className="max-w-44 truncate px-3 py-3 text-sm text-muted" title={r.groups.join(", ")}>{r.groups.join(", ")}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-display font-bold">{money(r.amount)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm">{formatDay(locale, r.dueDate)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm">{state(r)}</td>
                      <td className="whitespace-nowrap px-3 py-3 text-sm text-muted">{r.lastPaymentAt ? formatDay(locale, r.lastPaymentAt) : t("never")}</td>
                      <td className="px-3 py-3"><Phones r={r} /></td>
                      <td className="px-3 py-3 text-right">{record(r.studentId)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollFade>
          </>
        )}
      </div>
      <RecordPaymentModal open={payFor !== null} onClose={() => setPayFor(null)} studentId={payFor ?? undefined} today={today} />
    </>
  );
}
