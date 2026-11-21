"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { motion, AnimatePresence } from "framer-motion";
import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { formatUzPhone } from "@/lib/phone";
import { passwordStrength } from "@/lib/password";
import { cn } from "@/lib/utils";

/** Translates an error key from the shared Zod schemas / server actions. */
export function useErrorText() {
  const t = useTranslations();
  return (key?: string) => {
    if (!key) return undefined;
    if (t.has(`validation.${key}` as never)) return t(`validation.${key}` as never);
    if (t.has(`auth.errors.${key}` as never)) return t(`auth.errors.${key}` as never);
    return t("auth.errors.generic");
  };
}

export const inputBase =
  "w-full rounded-2xl bg-surface-2 px-4 py-3.5 text-base ring-1 ring-line outline-none transition-shadow placeholder:text-muted/70 focus:ring-4 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60";

export function Field({
  label, error, hint, optional, children, htmlFor,
}: { label: string; error?: string; hint?: ReactNode; optional?: boolean; children: ReactNode; htmlFor?: string }) {
  const t = useTranslations("common");
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 flex items-baseline gap-2 font-display text-sm font-semibold">
        {label}
        {optional && <span className="text-xs font-normal text-muted">{t("optional")}</span>}
      </label>
      {children}
      <AnimatePresence initial={false}>
        {error && (
          <motion.p
            role="alert"
            initial={{ opacity: 0, height: 0, y: -4 }}
            animate={{ opacity: 1, height: "auto", y: 0 }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-1.5 text-sm font-semibold text-pink"
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
      {hint && !error && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
    </div>
  );
}

export function TextInput({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input aria-invalid={invalid || undefined} className={cn(inputBase, invalid && "ring-2 ring-pink/60", className)} {...rest} />;
}

/** Uzbek phone input with live "+998 XX XXX XX XX" mask. Value is the formatted string. */
export function PhoneInput({
  value, onChange, invalid, ...rest
}: { value: string; onChange: (v: string) => void; invalid?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <TextInput
      type="tel"
      inputMode="tel"
      autoComplete="tel"
      placeholder="+998 90 123 45 67"
      value={value}
      invalid={invalid}
      onChange={(e) => onChange(formatUzPhone(e.target.value))}
      onFocus={() => !value && onChange("+998 ")}
      onBlur={() => value.replace(/\D/g, "") === "998" && onChange("")}
      {...rest}
    />
  );
}

export function PasswordInput({
  invalid, ...rest
}: { invalid?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [show, setShow] = useState(false);
  const t = useTranslations("auth");
  const id = useId();
  return (
    <div className="relative">
      <TextInput id={id} type={show ? "text" : "password"} invalid={invalid} className="pr-12" {...rest} />
      <button
        type="button"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? t("hidePassword") : t("showPassword")}
        className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-xl text-muted hover:text-ink"
      >
        {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
      </button>
    </div>
  );
}

const strengthColors = ["bg-line", "bg-pink", "bg-coral", "bg-sun", "bg-mint"];

export function StrengthMeter({ password }: { password: string }) {
  const t = useTranslations("auth");
  const score = passwordStrength(password);
  const labels = t.raw("strength") as string[];
  return (
    <div className="mt-2" aria-live="polite">
      <div className="flex gap-1.5">
        {[1, 2, 3, 4].map((i) => (
          <motion.span
            key={i}
            className={cn("h-2 flex-1 rounded-full", i <= score ? strengthColors[score] : "bg-line")}
            initial={false}
            animate={{ scaleY: i <= score ? 1 : 0.7, opacity: i <= score ? 1 : 0.6 }}
          />
        ))}
      </div>
      {password && <p className="mt-1 text-xs font-semibold text-muted">{labels[score]}</p>}
    </div>
  );
}

export function SelectInput({ className, children, ...rest }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={cn(inputBase, "appearance-none", className)} {...rest}>{children}</select>;
}
