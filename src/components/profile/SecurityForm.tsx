"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { changePasswordAction } from "@/app/actions/profile";
import { Field, PasswordInput, StrengthMeter, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { changePasswordSchema, fieldErrors } from "@/lib/validation";

export function SecurityForm() {
  const t = useTranslations("profile.security");
  const err = useErrorText();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [v, setV] = useState({ currentPassword: "", newPassword: "", confirmPassword: "" });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = changePasswordSchema.safeParse(v);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    start(async () => {
      const res = await changePasswordAction(v);
      if (!res.ok) {
        setErrors(res.errors);
        if (res.errors.form) toast.error(err(res.errors.form));
        return;
      }
      toast.success(t("done"));
      setV({ currentPassword: "", newPassword: "", confirmPassword: "" });
    });
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="card space-y-4 p-6">
      <h2 className="text-xl font-semibold">{t("title")}</h2>
      <Field label={t("current")} error={err(errors.currentPassword)}>
        <PasswordInput autoComplete="current-password" value={v.currentPassword} onChange={set("currentPassword")} invalid={!!errors.currentPassword} />
      </Field>
      <Field label={t("new")} error={err(errors.newPassword)}>
        <PasswordInput autoComplete="new-password" value={v.newPassword} onChange={set("newPassword")} invalid={!!errors.newPassword} />
        <StrengthMeter password={v.newPassword} />
      </Field>
      <Field label={t("confirm")} error={err(errors.confirmPassword)}>
        <PasswordInput autoComplete="new-password" value={v.confirmPassword} onChange={set("confirmPassword")} invalid={!!errors.confirmPassword} />
      </Field>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("submit")}</Button>
      </div>
    </form>
  );
}
