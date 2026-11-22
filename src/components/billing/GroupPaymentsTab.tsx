"use client";

import { Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { EmptyState, Section } from "@/components/admin/common";
import { ProgressBar } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import type { GroupPaymentRow } from "@/lib/billing-views";
import { formatDay } from "@/lib/weekday";
import { InvoiceChip, useMoney } from "./bits";
import { RecordPaymentModal } from "./RecordPaymentModal";

/** Group detail → Payments: current period per student, "18 / 22 paid", expected vs collected. */
export function GroupPaymentsTab({ data, canRecord, today }: { data: { rows: GroupPaymentRow[]; paidCount: number; total: number; expected: number; collected: number }; canRecord: boolean; today: string }) {
  const t = useTranslations("pay");
  const locale = useLocale();
  const money = useMoney();
  const [payFor, setPayFor] = useState<string | null>(null);
  const pct = data.total ? Math.round((data.paidCount / data.total) * 100) : 0;
  if (data.rows.length === 0) return <EmptyState compact title={t("grp.none")} mood="happy" />;
  return (
    <div className="space-y-5" data-testid="group-payments">
      <Section title={t("grp.period")}>
        <div className="grid items-center gap-4 sm:grid-cols-[1.4fr_1fr_1fr]">
          <div><p className="font-display text-2xl font-bold" data-testid="grp-progress">{t("grp.progress", { paid: data.paidCount, total: data.total })}</p><ProgressBar value={pct} className="mt-2" /></div>
          <div><p className="text-sm font-semibold text-muted">{t("grp.expected")}</p><p className="font-display text-2xl font-bold" data-testid="grp-expected">{money(data.expected)}</p></div>
          <div><p className="text-sm font-semibold text-muted">{t("grp.collected")}</p><p className="font-display text-2xl font-bold" data-testid="grp-collected">{money(data.collected)}</p></div>
        </div>
      </Section>
      <Section>
        <ul className="divide-y divide-line/70">
          {data.rows.map((r) => (
            <li key={r.studentId} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid="grp-row">
              <div className="min-w-0"><Link href={`/admin/students/${r.studentId}?tab=payments`} className="block truncate font-display font-semibold hover:text-primary">{r.fullName}</Link><p className="text-sm text-muted">{r.dueDate ? `${formatDay(locale, r.dueDate)} · ${money(r.paid)} / ${money(r.amount)}` : t("grp.noInvoice")}</p></div>
              <div className="flex items-center gap-2">
                {r.status && <InvoiceChip status={r.status} />}
                {canRecord && r.outstanding > 0 && <button type="button" onClick={() => setPayFor(r.studentId)} data-testid="grp-pay" className="inline-flex items-center gap-1 rounded-xl bg-primary/10 px-3 py-1.5 font-display text-sm font-semibold text-primary hover:bg-primary/20"><Plus className="h-4 w-4" />{t("record.btn")}</button>}
              </div>
            </li>
          ))}
        </ul>
      </Section>
      <RecordPaymentModal open={payFor !== null} onClose={() => setPayFor(null)} studentId={payFor ?? undefined} today={today} />
    </div>
  );
}
