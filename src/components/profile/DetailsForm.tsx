"use client";

import { Loader2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { updateProfileAction } from "@/app/actions/profile";
import { Field, PhoneInput, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { usePathname, useRouter } from "@/i18n/navigation";
import { REGIONS } from "@/lib/regions";
import { fieldErrors, isMinor, profileSchema } from "@/lib/validation";
import { cn } from "@/lib/utils";
import { formatUzPhone } from "@/lib/phone";
import type { ProfileData } from "./types";

export function DetailsForm({ data, onSaved }: { data: ProfileData; onSaved: (d: ProfileData) => void }) {
  const t = useTranslations("profile");
  const ta = useTranslations("auth");
  const tr = useTranslations("regions");
  const tc = useTranslations("common");
  const err = useErrorText();
  const { setTheme } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [v, setV] = useState<ProfileData>({ ...data, phone: formatUzPhone(data.phone), guardianPhone: data.guardianPhone ? formatUzPhone(data.guardianPhone) : "" });
  const [tag, setTag] = useState("");
  const set = <K extends keyof ProfileData>(k: K, val: ProfileData[K]) => setV((s) => ({ ...s, [k]: val }));
  const E = (k: string) => err(errors[k]);

  function addTag() {
    const x = tag.trim();
    if (x && !v.interests.includes(x) && x.length <= 30) set("interests", [...v.interests, x]);
    setTag("");
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { ...v };
    const parsed = profileSchema.safeParse(payload);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    if (v.role === "STUDENT" && !v.dateOfBirth) return setErrors({ dateOfBirth: "dobRequired" });
    setErrors({});
    const before = data;
    onSaved({ ...v, phone: parsed.data.phone, guardianPhone: parsed.data.guardianPhone ?? "" }); // optimistic
    start(async () => {
      const res = await updateProfileAction(payload);
      if (!res.ok) {
        onSaved(before); // roll back
        setErrors(res.errors);
        toast.error(err(res.errors.form) ?? ta("errors.generic"));
        return;
      }
      toast.success(t("saved"));
      setTheme(v.preferredTheme);
      if (v.preferredLocale !== data.preferredLocale) {
        document.cookie = `NEXT_LOCALE=${v.preferredLocale}; path=/; max-age=31536000; samesite=lax`;
        router.replace(pathname, { locale: v.preferredLocale });
      } else router.refresh();
    });
  }

  return (
    <form method="post" onSubmit={submit} noValidate className="card space-y-4 p-6">
      <h2 className="text-xl font-semibold">{t("details.title")}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("details.fullName")} error={E("fullName")} htmlFor="p-name">
          <TextInput id="p-name" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} invalid={!!errors.fullName} />
        </Field>
        <Field label={ta("phone")} error={E("phone")} htmlFor="p-phone">
          <PhoneInput id="p-phone" value={v.phone} onChange={(x) => set("phone", x)} invalid={!!errors.phone} />
        </Field>
        <Field label={ta("email")} optional error={E("email")} htmlFor="p-email">
          <TextInput id="p-email" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} invalid={!!errors.email} />
        </Field>
        <Field label={ta("dob")} optional={v.role !== "STUDENT"} error={E("dateOfBirth")} htmlFor="p-dob">
          <TextInput id="p-dob" type="date" value={v.dateOfBirth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => set("dateOfBirth", e.target.value)} invalid={!!errors.dateOfBirth} />
        </Field>
        <Field label={ta("gender")} optional>
          <div className="flex gap-2">
            {(["MALE", "FEMALE"] as const).map((g) => (
              <button key={g} type="button" aria-pressed={v.gender === g} onClick={() => set("gender", v.gender === g ? "" : g)}
                className={cn("flex-1 rounded-2xl px-3 py-3.5 font-display font-semibold ring-1 ring-line transition-colors", v.gender === g ? "bg-primary text-white shadow-clay ring-0" : "bg-surface-2")}>
                {ta(g === "MALE" ? "male" : "female")}
              </button>
            ))}
          </div>
        </Field>
        <Field label={ta("region")} error={E("region")} htmlFor="p-region">
          <SelectInput id="p-region" value={v.region} onChange={(e) => set("region", e.target.value)}>
            {REGIONS.map((r) => <option key={r} value={r}>{tr(r)}</option>)}
          </SelectInput>
        </Field>
        <Field label={ta("district")} error={E("district")} htmlFor="p-district">
          <TextInput id="p-district" value={v.district} onChange={(e) => set("district", e.target.value)} invalid={!!errors.district} />
        </Field>
        <Field label={t("details.address")} optional error={E("address")} htmlFor="p-address">
          <TextInput id="p-address" value={v.address} onChange={(e) => set("address", e.target.value)} invalid={!!errors.address} />
        </Field>
      </div>
      {v.role === "STUDENT" && (
        <Field label={ta("guardian")} optional error={E("guardianPhone")} htmlFor="p-guardian">
          <PhoneInput id="p-guardian" value={v.guardianPhone} onChange={(x) => set("guardianPhone", x)} invalid={!!errors.guardianPhone} />
          {isMinor(v.dateOfBirth) && !v.guardianPhone && <p className="mt-1.5 text-sm font-semibold text-coral">{ta("guardianMinor")}</p>}
        </Field>
      )}
      <Field label={t("details.bio")} optional error={E("bio")} htmlFor="p-bio">
        <textarea id="p-bio" rows={3} maxLength={300} placeholder={t("details.bioPlaceholder")} value={v.bio} onChange={(e) => set("bio", e.target.value)}
          className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none placeholder:text-muted/70 focus:ring-4 focus:ring-primary/30" />
      </Field>
      <Field label={t("details.interests")} optional error={E("interests")} htmlFor="p-tag">
        <div className="flex flex-wrap gap-2 rounded-2xl bg-surface-2 p-2.5 ring-1 ring-line focus-within:ring-4 focus-within:ring-primary/30">
          {v.interests.map((i) => (
            <span key={i} className="flex items-center gap-1 rounded-full bg-primary/12 py-1 pl-3 pr-1.5 text-sm font-semibold text-primary">
              {i}
              <button type="button" aria-label={`${tc("remove")} ${i}`} onClick={() => set("interests", v.interests.filter((x) => x !== i))} className="grid h-5 w-5 place-items-center rounded-full hover:bg-primary/20"><X className="h-3 w-3" /></button>
            </span>
          ))}
          <input id="p-tag" value={tag} placeholder={t("details.interestsPlaceholder")} onChange={(e) => setTag(e.target.value)} onBlur={addTag}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); addTag(); } }}
            className="min-w-40 flex-1 bg-transparent px-2 py-1.5 outline-none placeholder:text-muted/70" />
        </div>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("details.language")} htmlFor="p-lang">
          <SelectInput id="p-lang" value={v.preferredLocale} onChange={(e) => set("preferredLocale", e.target.value as ProfileData["preferredLocale"])}>
            <option value="uz">Oʻzbekcha</option><option value="ru">Русский</option><option value="en">English</option>
          </SelectInput>
        </Field>
        <Field label={t("details.theme")}>
          <div className="flex gap-2">
            {(["light", "dark"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={v.preferredTheme === m} onClick={() => set("preferredTheme", m)}
                className={cn("flex-1 rounded-2xl px-3 py-3.5 font-display font-semibold ring-1 ring-line transition-colors", v.preferredTheme === m ? "bg-primary text-white shadow-clay ring-0" : "bg-surface-2")}>
                {t(`details.${m}`)}
              </button>
            ))}
          </div>
        </Field>
      </div>
      {errors.form && <p role="alert" className="rounded-2xl bg-pink/10 px-4 py-3 font-semibold text-pink">{err(errors.form)}</p>}
      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending && <Loader2 className="h-5 w-5 animate-spin" />}{tc("save")}</Button>
      </div>
    </form>
  );
}
