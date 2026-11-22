"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Banknote, Building2, Check, CreditCard, Loader2, MoreHorizontal, Search, UserRound } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { enabledMethodsAction, payContextAction, recordPaymentAction, searchPayStudentsAction } from "@/app/actions/billing";
import { Mascot } from "@/components/brand/Mascot";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import { PAYMENT_METHODS, previewAllocation, parseMoney } from "@/lib/billing-core";
import type { PayContext, PayStudentHit } from "@/lib/billing-views";
import { formatDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { InvoiceChip, useMoney } from "./bits";

const ICON = { CASH: Banknote, CARD: CreditCard, BANK_TRANSFER: Building2, OTHER: MoreHorizontal } as const;
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(36).slice(2)}`);
const digits = (s: string) => s.replace(/\D/g, "");
const group3 = (s: string) => s.replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/**
 * "Record payment": find a student, see their balance and unpaid invoices, enter the amount (quick buttons), method, date and note,
 * see exactly how the amount will be applied, save. A fresh idempotency key per form makes a double click harmless.
 */
export function RecordPaymentModal({ open, onClose, studentId, today }: { open: boolean; onClose: () => void; studentId?: string; today: string }) {
  const t = useTranslations("pay.record");
  const tm = useTranslations("pay.methods");
  const locale = useLocale();
  const money = useMoney();
  const err = useErrorText();
  const router = useRouter();
  const [methods, setMethods] = useState<readonly string[]>(PAYMENT_METHODS);
  useEffect(() => { if (open) void enabledMethodsAction().then((m) => { setMethods(m); setMethod((cur) => ((m as string[]).includes(cur) ? cur : String(m[0]))); }); }, [open]);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PayStudentHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [ctx, setCtx] = useState<PayContext | null>(null);
  const [loadingCtx, setLoadingCtx] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<string>("CASH");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState<{ receiptNo: number; credit: number; duplicate: boolean } | null>(null);
  const [pending, start] = useTransition();
  const key = useRef(newKey());

  const reset = () => { setQ(""); setHits([]); setCtx(null); setAmount(""); setMethod("CASH"); setDate(today); setNote(""); setErrors({}); setDone(null); key.current = newKey(); };
  const loadCtx = async (id: string) => { setLoadingCtx(true); const c = await payContextAction(id); setCtx(c); setLoadingCtx(false); };

  // opening: reset, and load the preselected student
  useEffect(() => {
    if (!open) return;
    reset();
    if (studentId) void loadCtx(studentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, studentId]);

  // debounced student search
  useEffect(() => {
    if (ctx || q.trim().length < 2) { setHits([]); return; }
    setSearching(true);
    const id = setTimeout(async () => { setHits(await searchPayStudentsAction(q)); setSearching(false); }, 250);
    return () => clearTimeout(id);
  }, [q, ctx]);

  const value = parseMoney(amount) ?? 0;
  const preview = useMemo(() => (ctx ? previewAllocation(ctx.invoices, value) : null), [ctx, value]);
  const labelOf = (id: string) => ctx?.invoices.find((i) => i.id === id);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ctx) return;
    start(async () => {
      const res = await recordPaymentAction({ studentId: ctx.student.id, amount: value, method, paidAt: date, note: note.trim() || undefined, idempotencyKey: key.current });
      if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
      setErrors({}); setDone({ receiptNo: res.receiptNo, credit: res.credit, duplicate: res.duplicate });
      toast.success(res.duplicate ? t("duplicate") : t("done"));
      router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={t("title")} wide>
      <AnimatePresence mode="wait">
        {done ? (
          <motion.div key="done" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center py-4 text-center" data-testid="pay-success">
            <div className="relative">
              <Mascot size={150} mood="celebrate" />
              <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 380, damping: 14, delay: 0.15 }} className="absolute -right-2 top-2 grid h-12 w-12 place-items-center rounded-full bg-mint text-white shadow-clay"><Check className="h-7 w-7" strokeWidth={3} /></motion.span>
            </div>
            <h3 className="mt-3 text-2xl font-bold">{done.duplicate ? t("duplicate") : t("done")}</h3>
            <p className="mt-1 font-display text-lg font-semibold text-primary" data-testid="receipt-no">{t("receiptNo", { n: done.receiptNo })}</p>
            <p className="text-muted">{ctx?.student.fullName} · {money(value)}</p>
            {done.credit > 0 && <p className="mt-1 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">{t("creditLeft", { amount: money(done.credit) })}</p>}
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {!studentId && <Button type="button" variant="ghost" onClick={reset}>{t("another")}</Button>}
              <Button type="button" onClick={onClose} data-testid="pay-close">{t("close")}</Button>
            </div>
          </motion.div>
        ) : (
          <motion.form key="form" method="post" onSubmit={submit} noValidate initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4" data-testid="record-form">
            {!ctx ? (
              <div>
                <label className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3.5 shadow-soft focus-within:ring-4 focus-within:ring-primary/30">
                  <Search className="h-5 w-5 shrink-0 text-muted" aria-hidden />
                  <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} data-testid="pay-search" className="w-full min-w-0 bg-transparent outline-none placeholder:text-muted" />
                  {(searching || loadingCtx) && <Loader2 className="h-4 w-4 animate-spin text-muted" />}
                </label>
                {errors.studentId && <p role="alert" className="mt-1 text-sm font-semibold text-pink">{err(errors.studentId)}</p>}
                <ul className="mt-3 space-y-2" data-testid="pay-hits">
                  {hits.map((h) => (
                    <li key={h.id}>
                      <button type="button" onClick={() => void loadCtx(h.id)} data-testid="pay-hit" className="flex w-full flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface p-3.5 text-left shadow-soft transition-shadow hover:shadow-lift">
                        <span className="min-w-0"><span className="block truncate font-display font-semibold">{h.fullName}</span><span className="block truncate text-sm text-muted">{h.groups.join(", ") || "—"}</span></span>
                        <span className="flex flex-wrap gap-1.5">
                          {h.owes > 0 ? <span className="rounded-full bg-pink/15 px-2.5 py-0.5 text-xs font-bold text-[#c22f58] dark:text-pink">{t("owes", { amount: money(h.owes) })}</span> : <span className="rounded-full bg-mint/20 px-2.5 py-0.5 text-xs font-bold text-[#058a68] dark:text-mint">{t("settled")}</span>}
                          {h.credit > 0 && <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">{t("credit", { amount: money(h.credit) })}</span>}
                        </span>
                      </button>
                    </li>
                  ))}
                  {q.trim().length >= 2 && !searching && hits.length === 0 && <li className="rounded-2xl bg-surface-2 px-4 py-3 text-muted">{t("noStudents")}</li>}
                </ul>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-surface p-4 shadow-soft" data-testid="pay-student">
                  <div className="flex min-w-0 items-center gap-3"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-primary/10 text-primary"><UserRound className="h-5 w-5" /></span><div className="min-w-0"><p className="truncate font-display text-lg font-semibold">{ctx.student.fullName}</p><p className="text-sm text-muted">{ctx.invoices.length > 0 ? t("unpaid", { n: ctx.invoices.length }) : t("settled")}</p></div></div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ctx.totalOutstanding > 0 && <span className="rounded-full bg-pink/15 px-2.5 py-0.5 text-xs font-bold text-[#c22f58] dark:text-pink">{t("owes", { amount: money(ctx.totalOutstanding) })}</span>}
                    {ctx.credit > 0 && <span className="rounded-full bg-primary/15 px-2.5 py-0.5 text-xs font-bold text-primary">{t("credit", { amount: money(ctx.credit) })}</span>}
                    {!studentId && <button type="button" onClick={() => { setCtx(null); setAmount(""); }} className="rounded-xl px-2.5 py-1 font-display text-sm font-semibold text-primary hover:bg-primary/10">{t("change")}</button>}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("amount")} error={err(errors.amount)} htmlFor="pay-amount">
                    <TextInput id="pay-amount" inputMode="numeric" autoComplete="off" value={group3(digits(amount))} onChange={(e) => setAmount(digits(e.target.value))} placeholder="450 000" invalid={!!errors.amount} data-testid="pay-amount" />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" disabled={ctx.dueNow <= 0} onClick={() => setAmount(String(ctx.dueNow))} data-testid="pay-full" className="rounded-full bg-primary/10 px-3 py-1.5 text-sm font-bold text-primary transition-colors hover:bg-primary/20 disabled:opacity-40">{t("payFull")}{ctx.dueNow > 0 && ` · ${money(ctx.dueNow)}`}</button>
                      <button type="button" disabled={ctx.nextMonth <= 0} onClick={() => setAmount(String(ctx.nextMonth))} data-testid="pay-next" className="rounded-full bg-sun/30 px-3 py-1.5 text-sm font-bold text-[#8a6100] transition-colors hover:bg-sun/50 disabled:opacity-40 dark:text-sun">{t("payNext")}{ctx.nextMonth > 0 && ` · ${money(ctx.nextMonth)}`}</button>
                    </div>
                  </Field>
                  <Field label={t("date")} error={err(errors.paidAt)} htmlFor="pay-date">
                    <TextInput id="pay-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} invalid={!!errors.paidAt} data-testid="pay-date" />
                  </Field>
                </div>

                <fieldset>
                  <legend className="mb-1.5 font-display text-sm font-semibold">{t("method")}</legend>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label={t("method")}>
                    {PAYMENT_METHODS.filter((m) => methods.includes(m)).map((m) => { const I = ICON[m]; const on = method === m; return (
                      <button key={m} type="button" role="radio" aria-checked={on} onClick={() => setMethod(m)} data-testid={`method-${m}`}
                        className={cn("flex items-center justify-center gap-2 rounded-2xl px-3 py-3 font-display font-semibold transition-colors", on ? "bg-primary text-white shadow-clay" : "bg-surface text-ink shadow-soft hover:shadow-lift")}><I className="h-4 w-4" />{tm(m)}</button>); })}
                  </div>
                </fieldset>

                <Field label={t("note")} error={err(errors.note)} htmlFor="pay-note"><TextInput id="pay-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePh")} maxLength={300} data-testid="pay-note" /></Field>

                <div className="rounded-2xl bg-surface-2 p-4 ring-1 ring-line" data-testid="pay-preview">
                  <p className="font-display text-sm font-semibold text-muted">{t("preview")}</p>
                  {value <= 0 ? <p className="mt-2 text-muted">{t("previewEmpty")}</p> : preview && (
                    <ul className="mt-2 space-y-1.5">
                      {preview.parts.length === 0 && <li className="text-muted">{t("previewNone")}</li>}
                      {preview.parts.map((p) => { const inv = labelOf(p.invoiceId); return (
                        <li key={p.invoiceId} className="flex flex-wrap items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><span className="truncate font-semibold">{inv ? `${inv.groupName} · ${formatDay(locale, inv.dueDate)}` : ""}</span>{inv && <InvoiceChip status={inv.status} />}</span><span className="font-display font-bold">{money(p.amount)} <span className="text-sm font-semibold text-muted">{p.fully ? t("full") : t("partial")}</span></span></li>); })}
                      {preview.credit > 0 && preview.parts.length > 0 && <li className="font-semibold text-primary">{t("creditLeft", { amount: money(preview.credit) })}</li>}
                    </ul>
                  )}
                </div>
                {errors.form && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.form)}</p>}
                <div className="flex justify-end">
                  <Button type="submit" disabled={pending || value <= 0} data-testid="pay-submit">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{pending ? t("saving") : t("save")}</Button>
                </div>
              </>
            )}
          </motion.form>
        )}
      </AnimatePresence>
    </Modal>
  );
}
