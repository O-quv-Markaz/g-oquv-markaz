"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { registerAction } from "@/app/actions/auth";
import { Field, PasswordInput, PhoneInput, SelectInput, StrengthMeter, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import { isMinor, registerSchema } from "@/lib/validation";
import { REGIONS } from "@/lib/regions";
import { cn } from "@/lib/utils";

export function RegisterForm() {
  const t = useTranslations("auth");
  const tr = useTranslations("regions");
  const err = useErrorText();
  const locale = useLocale();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [v, setV] = useState({
    fullName: "", phone: "", email: "", password: "", confirmPassword: "", dateOfBirth: "",
    gender: "", region: "jizzakh", district: "Baxmal", guardianPhone: "",
  });
  const set = (k: keyof typeof v) => (val: string) => setV((s) => ({ ...s, [k]: val }));
  const minor = isMinor(v.dateOfBirth);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { ...v, locale };
    // Same schema as the server: instant client-side feedback.
    const parsed = registerSchema.safeParse(payload);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const i of parsed.error.issues) out[i.path.join(".")] ||= i.message;
      setErrors(out);
      return;
    }
    setErrors({});
    start(async () => {
      const res = await registerAction(payload);
      if (!res.ok) return setErrors(res.errors);
      window.location.assign(res.redirectTo);
    });
  }

  const E = (k: string) => err(errors[k]);
  return (
    <form method="post" onSubmit={submit} noValidate className="space-y-4">
      <h1 className="text-4xl font-bold">{t("registerTitle")}</h1>
      <p className="text-muted">{t("registerSubtitle")}</p>
      {errors.form && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.form)}</p>}

      <Field label={t("fullName")} error={E("fullName")} htmlFor="fullName">
        <TextInput id="fullName" autoComplete="name" value={v.fullName} onChange={(e) => set("fullName")(e.target.value)} invalid={!!errors.fullName} />
      </Field>
      <Field label={t("phone")} error={E("phone")} htmlFor="phone">
        <PhoneInput id="phone" value={v.phone} onChange={set("phone")} invalid={!!errors.phone} />
      </Field>
      <Field label={t("email")} optional error={E("email")} htmlFor="email">
        <TextInput id="email" type="email" autoComplete="email" value={v.email} onChange={(e) => set("email")(e.target.value)} invalid={!!errors.email} />
      </Field>
      <Field label={t("password")} error={E("password")} hint={t("passwordHint")}>
        <PasswordInput autoComplete="new-password" value={v.password} onChange={(e) => set("password")(e.target.value)} invalid={!!errors.password} />
        <StrengthMeter password={v.password} />
      </Field>
      <Field label={t("confirmPassword")} error={E("confirmPassword")}>
        <PasswordInput autoComplete="new-password" value={v.confirmPassword} onChange={(e) => set("confirmPassword")(e.target.value)} invalid={!!errors.confirmPassword} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("dob")} error={E("dateOfBirth")} htmlFor="dob">
          <TextInput id="dob" type="date" max={new Date().toISOString().slice(0, 10)} value={v.dateOfBirth} onChange={(e) => set("dateOfBirth")(e.target.value)} invalid={!!errors.dateOfBirth} />
        </Field>
        <Field label={t("gender")} optional error={E("gender")}>
          <div className="flex gap-2">
            {(["MALE", "FEMALE"] as const).map((g) => (
              <button key={g} type="button" aria-pressed={v.gender === g} onClick={() => set("gender")(v.gender === g ? "" : g)}
                className={cn("flex-1 rounded-2xl px-3 py-3.5 font-display font-semibold ring-1 ring-line transition-colors", v.gender === g ? "bg-primary text-white shadow-clay ring-0" : "bg-surface-2")}>
                {t(g === "MALE" ? "male" : "female")}
              </button>
            ))}
          </div>
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("region")} error={E("region")} htmlFor="region">
          <SelectInput id="region" value={v.region} onChange={(e) => set("region")(e.target.value)}>
            {REGIONS.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
          </SelectInput>
        </Field>
        <Field label={t("district")} error={E("district")} htmlFor="district">
          <TextInput id="district" value={v.district} onChange={(e) => set("district")(e.target.value)} invalid={!!errors.district} />
        </Field>
      </div>
      <Field label={t("guardian")} optional error={E("guardianPhone")} htmlFor="guardian">
        <PhoneInput id="guardian" value={v.guardianPhone} onChange={set("guardianPhone")} invalid={!!errors.guardianPhone} />
      </Field>
      {minor && !errors.guardianPhone && <p className="-mt-2 text-sm font-semibold text-coral">{t("guardianMinor")}</p>}

      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="h-5 w-5 animate-spin" />}
        {t("registerSubmit")}
      </Button>
      <p className="text-center text-muted">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-display font-semibold text-primary underline-offset-4 hover:underline">{t("loginLink")}</Link>
      </p>
    </form>
  );
}
