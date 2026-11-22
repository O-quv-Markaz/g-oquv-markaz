"use client";

import { Info, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveBillingSettingsAction } from "@/app/actions/billing";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";

export function BillingSettingsForm({ initial }: { initial: { graceDays: number; dueSoonDays: number; teachersCanRecordPayments: boolean } }) {
  const t = useTranslations("billing");
  const tp = useTranslations("pay.settings");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await saveBillingSettingsAction(v);
      if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
      setErrors({}); toast.success(t("saved")); router.refresh();
    });
  }
  return (
    <form method="post" onSubmit={submit} noValidate className="card space-y-4 p-5 sm:p-6" data-testid="billing-settings-form">
      <div>
        <h2 className="text-2xl font-bold">{t("title")}</h2>
        <p className="mt-1 text-muted">{t("subtitle")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("graceDays")} hint={t("graceHint")} error={err(errors.graceDays)} htmlFor="b-grace">
          <TextInput id="b-grace" type="number" inputMode="numeric" min={0} max={30} value={v.graceDays} onChange={(e) => setV((s) => ({ ...s, graceDays: Number(e.target.value) }))} invalid={!!errors.graceDays} />
        </Field>
        <Field label={t("dueSoonDays")} hint={t("dueSoonHint")} error={err(errors.dueSoonDays)} htmlFor="b-soon">
          <TextInput id="b-soon" type="number" inputMode="numeric" min={0} max={30} value={v.dueSoonDays} onChange={(e) => setV((s) => ({ ...s, dueSoonDays: Number(e.target.value) }))} invalid={!!errors.dueSoonDays} />
        </Field>
      </div>
      <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line">
        <input type="checkbox" checked={v.teachersCanRecordPayments} onChange={(e) => setV((s) => ({ ...s, teachersCanRecordPayments: e.target.checked }))} data-testid="teachers-can-record" className="mt-1 h-5 w-5 accent-[rgb(var(--primary))]" />
        <span><span className="block font-display font-semibold">{tp("teachers")}</span><span className="block text-sm text-muted">{tp("teachersHint")}</span></span>
      </label>
      <p className="flex items-start gap-2 rounded-2xl bg-primary/8 px-4 py-3 text-sm text-muted"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{t("overdueNote")}</p>
      <Button type="submit" disabled={pending}>{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
    </form>
  );
}
