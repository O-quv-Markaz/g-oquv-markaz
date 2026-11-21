"use client";

import { motion } from "framer-motion";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useState, useTransition } from "react";
import { loginAction } from "@/app/actions/auth";
import { Field, PasswordInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";

export function LoginForm({ locale, callbackUrl }: { locale: string; callbackUrl?: string }) {
  const t = useTranslations("auth");
  const tc = useTranslations("common");
  const err = useErrorText();
  const { setTheme } = useTheme();
  const [pending, start] = useTransition();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Phone numbers get masked; anything with a letter or @ is treated as email.
  const onIdentifier = (v: string) => setIdentifier(/[a-zA-Z@]/.test(v) ? v : /^[+\d\s()-]*$/.test(v) && v.replace(/\D/g, "").length ? formatUzPhone(v) : v);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const res = await loginAction({ identifier, password, remember }, locale, callbackUrl);
      if (!res.ok) {
        setErrors(res.errors);
        return;
      }
      if (res.theme) setTheme(res.theme);
      // Full navigation so the new session cookie is picked up everywhere.
      window.location.assign(res.redirectTo);
    });
  }

  return (
    <motion.form method="post" onSubmit={submit} noValidate className="space-y-4" animate={errors.form ? { x: [0, -8, 8, -5, 5, 0] } : {}} transition={{ duration: 0.4 }} key={errors.form ?? "ok"}>
      <h1 className="text-4xl font-bold">{t("loginTitle")}</h1>
      <p className="text-muted">{t("loginSubtitle")}</p>
      {errors.form && (
        <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.form)}</p>
      )}
      <Field label={t("identifier")} error={err(errors.identifier)} htmlFor="identifier">
        <TextInput id="identifier" name="identifier" autoComplete="username" placeholder={t("identifierPlaceholder")} value={identifier} onChange={(e) => onIdentifier(e.target.value)} invalid={!!errors.identifier} />
      </Field>
      <Field label={t("password")} error={err(errors.password)}>
        <PasswordInput name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} invalid={!!errors.password} />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="flex cursor-pointer items-center gap-2.5 font-semibold">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" />
          {t("remember")}
        </label>
        <span className="flex items-center gap-2 text-sm text-muted" aria-disabled>
          <span className="opacity-70">{t("forgot")}</span>
          <ComingSoon />
        </span>
      </div>
      <Button type="submit" disabled={pending} className="w-full">
        {pending && <Loader2 className="h-5 w-5 animate-spin" />}
        {t("submit")}
      </Button>
      <div className="flex items-center gap-3 text-sm text-muted"><span className="h-px flex-1 bg-line" />{tc("or")}<span className="h-px flex-1 bg-line" /></div>
      <button type="button" disabled className="flex w-full items-center justify-center gap-3 rounded-2xl bg-surface px-6 py-3 font-display font-semibold opacity-80 shadow-soft">
        <GoogleG /> {t("google")} <ComingSoon />
      </button>
      <p className="pt-2 text-center text-muted">
        {t("noAccount")}{" "}
        <Link href="/register" className="font-display font-semibold text-primary underline-offset-4 hover:underline">{t("registerLink")}</Link>
      </p>
    </motion.form>
  );
}

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}
