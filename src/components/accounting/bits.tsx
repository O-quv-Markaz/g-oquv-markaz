"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { formatMoney } from "@/lib/billing-core";
import { formatUzs, parseUzs } from "@/lib/format";
import { cn } from "@/lib/utils";
import { dayMedium, monthLong } from "@/lib/weekday";

export const METHODS = ["CASH", "CARD", "BANK_TRANSFER", "OTHER"] as const;
export const useMoney = () => { const l = useLocale(); return (n: number) => formatMoney(n, l); };
/** Category label: default categories are translated from their key, custom ones show their own name. */
export function useCatLabel() { const t = useTranslations("acc"); return (c: { key: string | null; name: string | null }) => (c.key ? t(`cat.${c.key}` as never) : c.name ?? ""); }
export function useDate() { const l = useLocale(); return (k: string) => dayMedium(l, k.slice(0, 10)); }
export function useMonthName() { const l = useLocale(); return (m: string, inSentence = false) => monthLong(l, m, inSentence); }

/** Whole-UZS input that shows thousands separators while typing and reports a number (0 when empty). */
export function MoneyInput({ value, onChange, ...rest }: { value: number | null; onChange: (n: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & { invalid?: boolean }) {
  return <TextInput inputMode="numeric" autoComplete="off" {...rest} value={value === null ? "" : formatUzs(value)} onChange={(e) => { const d = e.target.value.replace(/\D/g, "").slice(0, 12); onChange(d === "" ? null : parseUzs(d)); }} />;
}

const TONES: Record<string, string> = { ACTIVE: "bg-mint/25 text-[#0f7a4f]", VOIDED: "bg-pink/15 text-pink", DRAFT: "bg-sun/30 text-[#8a6100]", APPROVED: "bg-primary/15 text-primary", PAID: "bg-mint/25 text-[#0f7a4f]" };
export function Pill({ status, label, testid }: { status: string; label: string; testid?: string }) {
  return <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-xs font-bold", TONES[status] ?? "bg-surface-2 text-muted")} data-testid={testid ?? "status-pill"} data-status={status}>{label}</span>;
}
export function MethodSelect({ value, onChange, id }: { value: string; onChange: (v: string) => void; id?: string }) {
  const t = useTranslations("acc.method");
  return <SelectInput id={id} value={value} onChange={(e) => onChange(e.target.value)}>{METHODS.map((m) => <option key={m} value={m}>{t(m)}</option>)}</SelectInput>;
}

/** A dialog that asks for a reason (voiding, un-approving ...) and submits only when one is given. `onSubmit` returns an error code or null. */
export function ReasonDialog({ open, onClose, title, text, confirmLabel, onSubmit, testid = "reason" }: { open: boolean; onClose: () => void; title: string; text?: string; confirmLabel: string; onSubmit: (reason: string) => Promise<string | null>; testid?: string }) {
  const t = useTranslations("acc");
  const [reason, setReason] = useState(""), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const close = () => { if (!busy) { setReason(""); setErr(null); onClose(); } };
  return (
    <Modal open={open} onClose={close} title={title}>
      <form noValidate onSubmit={async (e) => { e.preventDefault(); setBusy(true); const r = await onSubmit(reason.trim()); setBusy(false); if (r) setErr(r); else { setReason(""); setErr(null); } }} className="space-y-4">
        {text && <p className="text-muted">{text}</p>}
        <Field label={t("reason")} htmlFor={`${testid}-input`} error={err ? (t.has(`err.${err}` as never) ? t(`err.${err}` as never) : t("err.generic")) : undefined}>
          <TextInput id={`${testid}-input`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} invalid={!!err} data-testid={`${testid}-input`} autoFocus />
        </Field>
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={close}>{t("cancel")}</Button><Button type="submit" variant="pink" disabled={busy} data-testid={`${testid}-confirm`}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{confirmLabel}</Button></div>
      </form>
    </Modal>
  );
}
export function useErr() { const t = useTranslations("acc"); return (code?: string) => (code ? (t.has(`err.${code}` as never) ? t(`err.${code}` as never) : t("err.generic")) : undefined); }

/** Month selector (YYYY-MM) that navigates with ?month=. */
export function MonthPicker({ value, onChange, max }: { value: string; onChange: (m: string) => void; max?: string }) {
  const t = useTranslations("acc");
  return <label className="flex items-center gap-2 text-sm font-semibold">{t("month")}<TextInput type="month" value={value} max={max} onChange={(e) => /^\d{4}-\d{2}$/.test(e.target.value) && onChange(e.target.value)} className="!w-auto" data-testid="month-picker" /></label>;
}
