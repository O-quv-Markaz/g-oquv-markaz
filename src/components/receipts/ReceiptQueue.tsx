"use client";

import { Check, FileText, Loader2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { approveReceiptAction, rejectReceiptAction } from "@/app/actions/receipts";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { formatMoney } from "@/lib/billing-core";
import type { QueueRow } from "@/lib/receipt-db";
import { cn } from "@/lib/utils";

const tone = { PENDING: "bg-sun/25 text-[#8a6100] dark:text-sun", APPROVED: "bg-mint/20 text-[#058a68] dark:text-mint", REJECTED: "bg-pink/15 text-pink" } as const;

/** The admin's queue: the picture, the amount, the student and the debt side by side; approve (a payment is recorded once) or reject with a reason. */
export function ReceiptQueue({ rows, methods, locale, decided }: { rows: QueueRow[]; methods: string[]; locale: string; decided: boolean }) {
  const t = useTranslations("rcp");
  const tm = useTranslations("pay.methods");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [ok, setOk] = useState<QueueRow | null>(null);
  const [no, setNo] = useState<QueueRow | null>(null);
  const [amount, setAmount] = useState(""), [method, setMethod] = useState(methods[0] ?? "BANK_TRANSFER"), [reason, setReason] = useState(""), [error, setError] = useState<string | undefined>();
  const err = (c: string) => t(`err.${c}` as never);

  function approve() {
    if (!ok) return;
    const n = Number(amount.replace(/[\s,]/g, ""));
    if (!Number.isInteger(n) || n < 1) return setError(err("invalid"));
    start(async () => {
      const r = await approveReceiptAction(ok.id, { amount: n, method });
      if (!r.ok) { setError(err(r.code)); if (r.code === "already") router.refresh(); return; }
      toast.success(t("queue.approved", { no: r.receiptNo })); setOk(null); router.refresh();
    });
  }
  function reject() {
    if (!no) return;
    start(async () => {
      const r = await rejectReceiptAction(no.id, reason);
      if (!r.ok) { setError(err(r.code)); if (r.code === "already") router.refresh(); return; }
      toast.success(t("queue.rejected")); setNo(null); router.refresh();
    });
  }

  if (rows.length === 0) return <p className="card p-6 text-muted" data-testid="rc-empty">{decided ? t("queue.emptyDecided") : t("queue.empty")}</p>;
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="rc-queue">
      {rows.map((r) => (
        <article key={r.id} className="card flex flex-col gap-4 p-4 sm:flex-row sm:p-5" data-testid={`rc-card-${r.id}`} data-status={r.status}>
          <a href={`/api/receipts/${r.id}/file`} target="_blank" rel="noopener noreferrer" className="grid h-40 w-full shrink-0 place-items-center overflow-hidden rounded-2xl bg-surface-2 ring-1 ring-line sm:w-36" aria-label={t("queue.open")}>
            {r.mime === "application/pdf" ? <span className="flex flex-col items-center gap-1 text-primary"><FileText className="h-10 w-10" aria-hidden /><span className="text-xs font-bold">PDF</span></span>
              // eslint-disable-next-line @next/next/no-img-element
              : <img src={`/api/receipts/${r.id}/file`} alt="" className="h-full w-full object-cover" loading="lazy" />}
          </a>
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2"><p className="font-display text-xl font-bold" data-testid="rc-amount-text">{formatMoney(r.amount, locale)}</p><span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", tone[r.status as keyof typeof tone])}>{t(`status.${r.status}` as never)}</span></div>
            <p><Link href={`/admin/students/${r.studentId}?tab=payments`} className="font-display font-semibold text-primary hover:underline">{r.studentName}</Link></p>
            <p className="text-sm text-muted">{r.forMonth} · {t("queue.date", { date: r.paidOn })} · {t("queue.by", { by: r.submittedByName })} · {t(`source.${r.source}` as never)}</p>
            {r.note && <p className="text-sm">📝 {r.note}</p>}
            <p className={cn("text-sm font-semibold", r.debt.outstanding > 0 ? "text-pink" : "text-[#058a68] dark:text-mint")} data-testid="rc-debt">
              {r.debt.outstanding > 0 ? t("queue.debt", { x: formatMoney(r.debt.outstanding, locale), over: formatMoney(r.debt.overdue, locale) }) : t("queue.noDebt")}{r.debt.credit > 0 ? ` · ${t("queue.credit", { x: formatMoney(r.debt.credit, locale) })}` : ""}
            </p>
            {decided && <p className="text-sm text-muted">{r.status === "APPROVED" ? t("queue.approvedBy", { by: r.reviewerName ?? "—", no: r.receiptNo ?? "—" }) : t("queue.rejectedBy", { by: r.reviewerName ?? "—", reason: r.rejectReason ?? "—" })}</p>}
            {!decided && (
              <div className="flex flex-wrap gap-2 pt-1">
                <Button type="button" onClick={() => { setAmount(String(r.amount)); setMethod(methods[0] ?? "BANK_TRANSFER"); setError(undefined); setOk(r); }} data-testid={`rc-approve-${r.id}`}><Check className="h-5 w-5" aria-hidden />{t("queue.approve")}</Button>
                <Button type="button" variant="ghost" onClick={() => { setReason(""); setError(undefined); setNo(r); }} data-testid={`rc-reject-${r.id}`}><X className="h-5 w-5" aria-hidden />{t("queue.reject")}</Button>
              </div>
            )}
          </div>
        </article>
      ))}

      <Modal open={!!ok} onClose={() => setOk(null)} title={t("queue.approveTitle")}>
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("queue.approveHint", { student: ok?.studentName ?? "" })}</p>
          <Field label={t("queue.amount")} htmlFor="rc-amount"><TextInput id="rc-amount" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="rc-amount" autoFocus /></Field>
          <Field label={t("queue.method")} htmlFor="rc-method"><SelectInput id="rc-method" value={method} onChange={(e) => setMethod(e.target.value)} data-testid="rc-method">{methods.map((m) => <option key={m} value={m}>{tm(m as never)}</option>)}</SelectInput></Field>
          {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="rc-error">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOk(null)}>{t("queue.cancel")}</Button><Button type="button" disabled={pending} onClick={approve} data-testid="rc-confirm-approve">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("queue.approve")}</Button></div>
        </div>
      </Modal>
      <Modal open={!!no} onClose={() => setNo(null)} title={t("queue.rejectTitle")}>
        <div className="space-y-4">
          <Field label={t("queue.reason")} htmlFor="rc-reason" hint={t("queue.reasonHint")}><TextInput id="rc-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} data-testid="rc-reason" autoFocus /></Field>
          {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="rc-error">{error}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setNo(null)}>{t("queue.cancel")}</Button><Button type="button" variant="pink" disabled={pending} onClick={reject} data-testid="rc-confirm-reject">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("queue.reject")}</Button></div>
        </div>
      </Modal>
    </div>
  );
}
