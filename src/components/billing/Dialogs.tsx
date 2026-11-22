"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { adjustInvoiceAction, voidPaymentAction } from "@/app/actions/billing";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import { parseMoney } from "@/lib/billing-core";
import { useMoney } from "./bits";

const group3 = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** Voids a payment (admin): never deletes, asks for a reason, confirms. */
export function VoidPaymentDialog({ payment, onClose }: { payment: { id: string; receiptNo: number; amount: number } | null; onClose: () => void }) {
  const t = useTranslations("pay.void");
  const tc = useTranslations("common");
  const err = useErrorText();
  const router = useRouter();
  const money = useMoney();
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  useEffect(() => { if (payment) { setReason(""); setErrors({}); } }, [payment]);
  function confirm() {
    if (!payment) return;
    start(async () => {
      const r = await voidPaymentAction({ paymentId: payment.id, reason });
      if (!r.ok) { setErrors(r.errors); if (r.errors.form) toast.error(err(r.errors.form)); return; }
      toast.success(t("done")); onClose(); router.refresh();
    });
  }
  return (
    <Modal open={!!payment} onClose={() => !pending && onClose()} title={payment ? t("title", { n: payment.receiptNo }) : ""}>
      <p className="text-muted">{t("warn")}</p>
      {payment && <p className="mt-2 font-display text-lg font-semibold">{money(payment.amount)}</p>}
      <div className="mt-4">
        <Field label={t("reason")} error={err(errors.reason)} htmlFor="void-reason">
          <TextInput id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("reasonPh")} maxLength={200} invalid={!!errors.reason} data-testid="void-reason" autoFocus />
        </Field>
      </div>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" type="button" onClick={onClose} disabled={pending}>{tc("cancel")}</Button>
        <Button variant="pink" type="button" onClick={confirm} disabled={pending} data-testid="void-confirm">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("confirm")}</Button>
      </div>
    </Modal>
  );
}

/** Sets the amount of one invoice (admin), with a mandatory reason. */
export function AdjustInvoiceDialog({ invoice, onClose }: { invoice: { id: string; amount: number; originalAmount: number } | null; onClose: () => void }) {
  const t = useTranslations("pay.adjust");
  const tc = useTranslations("common");
  const err = useErrorText();
  const router = useRouter();
  const money = useMoney();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  useEffect(() => { if (invoice) { setAmount(String(invoice.amount)); setReason(""); setErrors({}); } }, [invoice]);
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!invoice) return;
    start(async () => {
      const n = parseMoney(amount);
      const r = await adjustInvoiceAction({ invoiceId: invoice.id, amount: n ?? -1, reason });
      if (!r.ok) { setErrors(r.errors); if (r.errors.form) toast.error(err(r.errors.form)); return; }
      toast.success(t("done")); onClose(); router.refresh();
    });
  }
  return (
    <Modal open={!!invoice} onClose={() => !pending && onClose()} title={t("title")}>
      <form method="post" onSubmit={save} noValidate className="space-y-4">
        {invoice && <p className="text-muted">{t("hint", { amount: money(invoice.originalAmount) })}</p>}
        <Field label={t("amount")} error={err(errors.amount)} htmlFor="adj-amount"><TextInput id="adj-amount" inputMode="numeric" value={group3(amount.replace(/\D/g, ""))} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} invalid={!!errors.amount} data-testid="adjust-amount" /></Field>
        <Field label={t("reason")} error={err(errors.reason)} htmlFor="adj-reason"><TextInput id="adj-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("reasonPh")} maxLength={200} invalid={!!errors.reason} data-testid="adjust-reason" /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose} disabled={pending}>{tc("cancel")}</Button>
          <Button type="submit" disabled={pending} data-testid="adjust-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
        </div>
      </form>
    </Modal>
  );
}
