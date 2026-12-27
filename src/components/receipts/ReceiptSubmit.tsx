"use client";

import { Loader2, Upload } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

const monthLabel = (m: string, locale: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(locale === "uz" ? "uz-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Send a payment receipt (photo or PDF), who it is for and which month. A student sends for themselves, a parent picks one of the linked children. */
export function ReceiptSubmit({ students, months, today, defaultMonth, defaultAmount }: { students: { id: string; name: string }[]; months: string[]; today: string; defaultMonth: string; defaultAmount: number }) {
  const t = useTranslations("rcp");
  const locale = useLocale();
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | undefined>();
  const [form, setForm] = useState({ studentId: students[0]?.id ?? "", amount: defaultAmount > 0 ? String(defaultAmount) : "", paidOn: today, forMonth: defaultMonth, note: "" });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    const file = fileRef.current?.files?.[0];
    const amount = Number(form.amount.replace(/[\s,]/g, ""));
    if (!file) return setError(t("err.noFile"));
    if (!Number.isInteger(amount) || amount < 1000) return setError(t("err.invalid"));
    if (file.size > 5 * 1024 * 1024) return setError(t("err.tooLarge"));
    start(async () => {
      const fd = new FormData();
      fd.set("file", file); fd.set("studentId", form.studentId); fd.set("amount", String(amount)); fd.set("paidOn", form.paidOn); fd.set("forMonth", form.forMonth); fd.set("note", form.note);
      const r = await fetch("/api/receipts", { method: "POST", body: fd }).then((x) => x.json() as Promise<{ ok: boolean; code?: string }>).catch(() => ({ ok: false, code: "failed" }));
      if (!r.ok) return setError(t(`err.${r.code}` as never));
      toast.success(t("sent"));
      if (fileRef.current) fileRef.current.value = "";
      setForm((f) => ({ ...f, note: "" }));
      router.refresh();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="card space-y-4 p-5 sm:p-6" data-testid="rcp-form">
      <div><h2 className="text-xl font-bold">{t("send.title")}</h2><p className="mt-1 text-sm text-muted">{t("send.hint")}</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        {students.length > 1 && (
          <Field label={t("send.student")} htmlFor="rcp-student">
            <SelectInput id="rcp-student" value={form.studentId} onChange={(e) => setForm({ ...form, studentId: e.target.value })} data-testid="rcp-student">{students.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</SelectInput>
          </Field>
        )}
        <Field label={t("send.amount")} htmlFor="rcp-amount"><TextInput id="rcp-amount" inputMode="numeric" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} data-testid="rcp-amount" /></Field>
        <Field label={t("send.month")} htmlFor="rcp-month">
          <SelectInput id="rcp-month" value={form.forMonth} onChange={(e) => setForm({ ...form, forMonth: e.target.value })} data-testid="rcp-month">{months.map((m) => <option key={m} value={m}>{monthLabel(m, locale)}</option>)}</SelectInput>
        </Field>
        <Field label={t("send.date")} htmlFor="rcp-date"><TextInput id="rcp-date" type="date" max={today} value={form.paidOn} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} data-testid="rcp-date" /></Field>
        <Field label={t("send.note")} htmlFor="rcp-note" optional><TextInput id="rcp-note" maxLength={300} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} data-testid="rcp-note" /></Field>
        <Field label={t("send.file")} htmlFor="rcp-file" hint={t("send.fileHint")}>
          <input ref={fileRef} id="rcp-file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" className="block w-full rounded-2xl bg-surface-2 px-4 py-3 text-sm ring-1 ring-line file:mr-3 file:rounded-xl file:border-0 file:bg-primary/10 file:px-3 file:py-1.5 file:font-semibold file:text-primary" data-testid="rcp-file" />
        </Field>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="rcp-error">{error}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={pending} data-testid="rcp-submit">{pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}{t("send.submit")}</Button></div>
    </form>
  );
}
