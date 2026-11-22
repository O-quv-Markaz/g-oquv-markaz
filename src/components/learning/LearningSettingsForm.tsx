"use client";

import { Info, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveLearningSettingsAction } from "@/app/actions/learning-settings";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { STREAK_RULE, type UploadSettings } from "@/lib/learn-core";

export function LearningSettingsForm({ initial }: { initial: UploadSettings }) {
  const t = useTranslations("lrn.set");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const toggles = ["allowPdf", "allowDocuments", "allowAudio", "allowImages"] as const;
  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveLearningSettingsAction(v);
      if (!r.ok) { setErrors(r.errors); if (r.errors.form) toast.error(err(r.errors.form)); return; }
      setErrors({}); toast.success(t("saved")); router.refresh();
    });
  }
  return (
    <form method="post" onSubmit={submit} noValidate className="card space-y-4 p-5 sm:p-6" data-testid="learning-settings-form">
      <div><h2 className="text-2xl font-bold">{t("title")}</h2><p className="mt-1 text-muted">{t("subtitle")}</p></div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("docMb")} error={err(errors.docMb)} htmlFor="s-doc"><TextInput id="s-doc" type="number" min={1} max={500} value={v.docMb} onChange={(e) => setV((s) => ({ ...s, docMb: Number(e.target.value) }))} invalid={!!errors.docMb} data-testid="s-doc-mb" /></Field>
        <Field label={t("imageMb")} error={err(errors.imageMb)} htmlFor="s-img"><TextInput id="s-img" type="number" min={1} max={25} value={v.imageMb} onChange={(e) => setV((s) => ({ ...s, imageMb: Number(e.target.value) }))} invalid={!!errors.imageMb} data-testid="s-image-mb" /></Field>
      </div>
      <fieldset><legend className="mb-2 font-display text-sm font-semibold">{t("allowed")}</legend>
        <div className="grid gap-2 sm:grid-cols-2">{toggles.map((k) => (
          <label key={k} className="flex cursor-pointer items-center gap-3 rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line"><input type="checkbox" checked={v[k]} onChange={(e) => setV((s) => ({ ...s, [k]: e.target.checked }))} data-testid={`s-${k}`} className="h-5 w-5 accent-[rgb(var(--primary))]" /><span className="font-semibold">{t(k)}</span></label>))}</div>
      </fieldset>
      <div className="flex items-start gap-2 rounded-2xl bg-primary/8 px-4 py-3 text-sm text-muted"><Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden /><p><span className="font-display font-semibold text-ink">{t("streak")}: </span>{t("streakText", { min: STREAK_RULE.minSeconds / 60, n: STREAK_RULE.minLessons })}</p></div>
      <Button type="submit" disabled={pending} data-testid="s-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
    </form>
  );
}
