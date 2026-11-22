"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { savePaySettingsAction } from "@/app/actions/admin/staff";
import { PageHeader } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { formatUzs, parseUzs } from "@/lib/format";
import type { PaySettings } from "@/lib/pay-settings";

export function PaySettingsForm({ initial }: { initial: PaySettings }) {
  const t = useTranslations("tg.payset"); const tm = useTranslations("pay.methods"); const router = useRouter();
  const [v, setV] = useState(initial), [err, setErr] = useState(""), [pending, start] = useTransition();
  const toggle = (m: string) => setV((s) => ({ ...s, methods: (s.methods.includes(m as never) ? s.methods.filter((x) => x !== m) : [...s.methods, m]) as PaySettings["methods"] }));
  const submit = (e: React.FormEvent) => { e.preventDefault(); start(async () => { const r = await savePaySettingsAction(v); if (!r.ok) return void setErr(r.code); setErr(""); toast.success(t("saved")); router.refresh(); }); };
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <form onSubmit={submit} noValidate className="card max-w-2xl space-y-5 p-5 sm:p-6" data-testid="pay-settings-form">
        <Field label={t("fee")} htmlFor="ps-fee" hint={t("feeHint")}><TextInput id="ps-fee" inputMode="numeric" value={formatUzs(v.defaultMonthlyFee)} onChange={(e) => setV({ ...v, defaultMonthlyFee: parseUzs(e.target.value) })} data-testid="ps-fee" /></Field>
        <fieldset><legend className="mb-2 font-display text-sm font-semibold">{t("methods")}</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-2">{(["CASH", "CARD", "BANK_TRANSFER", "OTHER"] as const).map((m) => <label key={m} className="flex cursor-pointer items-center gap-2 font-semibold"><input type="checkbox" checked={v.methods.includes(m)} onChange={() => toggle(m)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid={`ps-method-${m}`} />{tm(m)}</label>)}</div>
          <p className="mt-1 text-sm text-muted">{t("methodsHint")}</p></fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("grace")} htmlFor="ps-grace" hint={t("graceHint")}><TextInput id="ps-grace" type="number" min={0} max={30} value={v.graceDays} onChange={(e) => setV({ ...v, graceDays: Number(e.target.value) })} data-testid="ps-grace" /></Field>
          <Field label={t("dueSoon")} htmlFor="ps-soon" hint={t("dueSoonHint")}><TextInput id="ps-soon" type="number" min={0} max={30} value={v.dueSoonDays} onChange={(e) => setV({ ...v, dueSoonDays: Number(e.target.value) })} data-testid="ps-soon" /></Field>
        </div>
        {err && <p className="text-sm text-pink" role="alert" data-testid="ps-error">{err === "methodsRequired" ? t("methodsRequired") : t("invalid")}</p>}
        <div className="flex justify-end"><Button type="submit" disabled={pending} data-testid="ps-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button></div>
      </form>
    </>
  );
}
