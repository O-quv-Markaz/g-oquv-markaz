"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { confirmResetAction, requestResetAction } from "@/app/actions/telegram";
import { Field, PasswordInput, PhoneInput, StrengthMeter, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";

/** Step 1: phone -> code via Telegram. Step 2: code + new password. The first answer is the same whether or not the account exists. */
export function ForgotPasswordForm() {
  const t = useTranslations("tg.forgot");
  const [step, setStep] = useState<1 | 2>(1), [pending, start] = useTransition();
  const [phone, setPhone] = useState(""), [code, setCode] = useState(""), [pw, setPw] = useState(""), [pw2, setPw2] = useState("");
  const [err, setErr] = useState<string>("");

  const send = (e: React.FormEvent) => { e.preventDefault(); setErr(""); start(async () => { const r = await requestResetAction(phone); if (!r.ok) return void setErr(r.code); setStep(2); }); };
  const confirm = (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    start(async () => {
      const r = await confirmResetAction({ phone, code, password: pw, confirm: pw2 });
      if (!r.ok) return void setErr(r.code);
      toast.success(t("done")); window.location.assign("/login");
    });
  };
  return (
    <div className="space-y-4" data-testid="forgot">
      <h1 className="text-4xl font-bold">{t("title")}</h1>
      {step === 1 ? (
        <form onSubmit={send} noValidate className="space-y-4" data-testid="forgot-step1">
          <p className="text-muted">{t("subtitle")}</p>
          <Field label={t("phone")} htmlFor="f-phone" error={err ? t(`err.${err}` as never) : undefined}><PhoneInput id="f-phone" value={phone} onChange={setPhone} invalid={!!err} data-testid="f-phone" autoFocus /></Field>
          <Button type="submit" className="w-full" disabled={pending} data-testid="f-send">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("send")}</Button>
        </form>
      ) : (
        <form onSubmit={confirm} noValidate className="space-y-4" data-testid="forgot-step2">
          <p className="rounded-2xl bg-primary/10 p-3 text-sm" role="status" data-testid="forgot-generic">{t("generic")}</p>
          <p className="text-sm text-muted">{t("askStaff")}</p>
          <Field label={t("code")} htmlFor="f-code"><TextInput id="f-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} data-testid="f-code" autoFocus /></Field>
          <Field label={t("newPassword")} htmlFor="f-pw"><PasswordInput id="f-pw" name="new" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} data-testid="f-pw" /></Field>
          <StrengthMeter password={pw} />
          <Field label={t("confirm")} htmlFor="f-pw2"><PasswordInput id="f-pw2" name="confirm" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} data-testid="f-pw2" /></Field>
          {err && <p className="text-sm text-pink" role="alert" data-testid="f-error">{t(`err.${err}` as never)}</p>}
          <Button type="submit" className="w-full" disabled={pending} data-testid="f-confirm">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("reset")}</Button>
          <button type="button" onClick={() => { setStep(1); setErr(""); }} className="text-sm font-semibold text-primary">{t("again")}</button>
        </form>
      )}
      <p className="text-center"><Link href="/login" className="font-semibold text-primary">{t("back")}</Link></p>
    </div>
  );
}
