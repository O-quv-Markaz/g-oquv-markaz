"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { setNewPasswordAction } from "@/app/actions/password";
import { Field, PasswordInput, StrengthMeter, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { passwordField } from "@/lib/validation";

export function SetPasswordForm({ locale }: { locale: string }) {
  const t = useTranslations("setPassword");
  const err = useErrorText();
  const [pending, start] = useTransition();
  const [v, setV] = useState({ newPassword: "", confirmPassword: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const p = passwordField.safeParse(v.newPassword);
    if (!p.success) return setErrors({ newPassword: p.error.issues[0]!.message });
    if (v.newPassword !== v.confirmPassword) return setErrors({ confirmPassword: "passwordMismatch" });
    setErrors({});
    start(async () => {
      const res = await setNewPasswordAction(v, locale);
      if (!res.ok) return setErrors(res.errors);
      window.location.assign(res.redirectTo);
    });
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="space-y-4">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      <p className="text-muted">{t("subtitle")}</p>
      {errors.form && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.form)}</p>}
      <Field label={t("new")} error={err(errors.newPassword)}>
        <PasswordInput autoComplete="new-password" value={v.newPassword} onChange={(e) => setV((s) => ({ ...s, newPassword: e.target.value }))} invalid={!!errors.newPassword} />
        <StrengthMeter password={v.newPassword} />
      </Field>
      <Field label={t("confirm")} error={err(errors.confirmPassword)}>
        <PasswordInput autoComplete="new-password" value={v.confirmPassword} onChange={(e) => setV((s) => ({ ...s, confirmPassword: e.target.value }))} invalid={!!errors.confirmPassword} />
      </Field>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="h-5 w-5 animate-spin" />}
        {t("submit")}
      </Button>
    </form>
  );
}
