import { CheckCircle2, Clock, FileText, XCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { formatMoney } from "@/lib/billing-core";
import type { ReceiptRow } from "@/lib/receipt-db";
import { cn } from "@/lib/utils";

const tone = { PENDING: "bg-sun/25 text-[#8a6100] dark:text-sun", APPROVED: "bg-mint/20 text-[#058a68] dark:text-mint", REJECTED: "bg-pink/15 text-pink" } as const;
const icon = { PENDING: Clock, APPROVED: CheckCircle2, REJECTED: XCircle } as const;

/** A student's (or child's) receipts with their status, newest first. A rejected one shows the reason. */
export function ReceiptList({ rows, locale }: { rows: ReceiptRow[]; locale: string }) {
  const t = useTranslations("rcp");
  if (rows.length === 0) return <p className="text-muted" data-testid="rcp-empty">{t("list.empty")}</p>;
  return (
    <ul className="divide-y divide-line/70" data-testid="rcp-list">
      {rows.map((r) => {
        const s = r.status as keyof typeof tone, I = icon[s];
        return (
          <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 py-3" data-testid={`rcp-row-${r.id}`} data-status={r.status}>
            <div className="min-w-0">
              <p className="font-display font-semibold">{formatMoney(r.amount, locale)} · {r.forMonth}</p>
              <p className="text-sm text-muted">{t("list.sent", { date: r.paidOn, by: r.submittedByName })}{r.note ? ` · ${r.note}` : ""}</p>
              {r.status === "REJECTED" && <p className="mt-1 text-sm font-semibold text-pink" data-testid="rcp-reason">{t("list.reason", { reason: r.rejectReason ?? "—" })}</p>}
              {r.status === "APPROVED" && r.receiptNo !== null && <p className="mt-1 text-sm text-muted">{t("list.receiptNo", { no: r.receiptNo })}{r.paymentVoided ? ` · ${t("list.voided")}` : ""}</p>}
              <a href={`/api/receipts/${r.id}/file`} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline"><FileText className="h-4 w-4" aria-hidden />{t("list.open")}</a>
            </div>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold", tone[s])}><I className="h-3.5 w-3.5" aria-hidden />{t(`status.${r.status}` as never)}</span>
          </li>
        );
      })}
    </ul>
  );
}
