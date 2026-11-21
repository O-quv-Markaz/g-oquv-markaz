"use client";

import { AlertTriangle, Loader2, LocateFixed } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveAttendanceSettingsAction } from "@/app/actions/attendance-settings";
import { Field, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export interface SettingsValues {
  qrMode: "STATIC" | "ROTATING"; qrRotationSeconds: number; geofenceMode: "OFF" | "FLAG" | "ENFORCE";
  geofenceRadiusMeters: number; maxGpsAccuracyMeters: number; centerLat: string; centerLng: string;
  defaultCheckInOpensMinutesBefore: number; defaultCheckInClosesMinutesAfter: number; defaultCheckOutOpensMinutesBefore: number; defaultCheckOutClosesMinutesAfter: number;
  defaultCheckOutPolicy: "REQUIRED" | "FLAG_ONLY";
}

const card = "card space-y-4 p-5 sm:p-6";

export function SettingsForm({ initial }: { initial: SettingsValues }) {
  const t = useTranslations("att.settings");
  const tq = useTranslations("att.qr");
  const tg = useTranslations("admin.groupForm");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [locating, setLocating] = useState(false);
  const set = <K extends keyof SettingsValues>(k: K, val: SettingsValues[K]) => setV((s) => ({ ...s, [k]: val }));
  const hasCenter = v.centerLat.trim() !== "" && v.centerLng.trim() !== "";
  const num = (e: React.ChangeEvent<HTMLInputElement>) => Number(e.target.value);

  function useMyLocation() {
    if (!("geolocation" in navigator)) return void toast.error(t("locError"));
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => { set("centerLat", p.coords.latitude.toFixed(6)); set("centerLng", p.coords.longitude.toFixed(6)); setLocating(false); toast.success(t("located")); },
      () => { setLocating(false); toast.error(t("locError")); },
      { enableHighAccuracy: true, timeout: 12_000 },
    );
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { ...v, centerLat: v.centerLat.trim() === "" ? null : Number(v.centerLat), centerLng: v.centerLng.trim() === "" ? null : Number(v.centerLng) };
    start(async () => {
      const res = await saveAttendanceSettingsAction(payload);
      if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
      setErrors({}); toast.success(t("saved")); router.refresh();
    });
  }
  const win = (k: keyof SettingsValues, label: string) => (
    <Field label={label} error={err(errors[k])} htmlFor={`s-${k}`}><TextInput id={`s-${k}`} type="number" inputMode="numeric" min={0} max={180} value={v[k] as number} onChange={(e) => set(k, num(e) as never)} invalid={!!errors[k]} /></Field>
  );

  return (
    <form method="post" onSubmit={submit} noValidate className="space-y-5" data-testid="settings-form">
      <section className={card}>
        <h2 className="text-xl font-semibold">{t("qrSection")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("mode")} htmlFor="s-mode"><SelectInput id="s-mode" value={v.qrMode} onChange={(e) => set("qrMode", e.target.value as SettingsValues["qrMode"])}><option value="STATIC">{tq("static")}</option><option value="ROTATING">{tq("rotating")}</option></SelectInput></Field>
          {v.qrMode === "ROTATING" && <Field label={t("rotation")} error={err(errors.qrRotationSeconds)} htmlFor="s-rot"><TextInput id="s-rot" type="number" min={10} max={300} value={v.qrRotationSeconds} onChange={(e) => set("qrRotationSeconds", num(e))} invalid={!!errors.qrRotationSeconds} /></Field>}
        </div>
      </section>

      <section className={card}>
        <div><h2 className="text-xl font-semibold">{t("geoSection")}</h2><p className="text-sm text-muted">{t("geoHelp")}</p></div>
        <Field label={t("geofence")} htmlFor="s-geo">
          <SelectInput id="s-geo" value={v.geofenceMode} onChange={(e) => set("geofenceMode", e.target.value as SettingsValues["geofenceMode"])} data-testid="geo-mode">
            <option value="OFF">{t("geoOff")}</option><option value="FLAG">{t("geoFlag")}</option><option value="ENFORCE">{t("geoEnforce")}</option>
          </SelectInput>
        </Field>
        {v.geofenceMode !== "OFF" && !hasCenter && <p className="flex items-start gap-2 rounded-2xl bg-sun/25 px-4 py-3 text-sm font-semibold" data-testid="no-center"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("noCenter")}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("lat")} error={err(errors.centerLat)} htmlFor="s-lat"><TextInput id="s-lat" inputMode="decimal" value={v.centerLat} onChange={(e) => set("centerLat", e.target.value)} invalid={!!errors.centerLat} data-testid="lat" /></Field>
          <Field label={t("lng")} error={err(errors.centerLng)} htmlFor="s-lng"><TextInput id="s-lng" inputMode="decimal" value={v.centerLng} onChange={(e) => set("centerLng", e.target.value)} invalid={!!errors.centerLng} data-testid="lng" /></Field>
          <Field label={t("radius")} error={err(errors.geofenceRadiusMeters)} htmlFor="s-rad"><TextInput id="s-rad" type="number" min={20} max={5000} value={v.geofenceRadiusMeters} onChange={(e) => set("geofenceRadiusMeters", num(e))} invalid={!!errors.geofenceRadiusMeters} /></Field>
          <Field label={t("accuracy")} error={err(errors.maxGpsAccuracyMeters)} htmlFor="s-acc"><TextInput id="s-acc" type="number" min={20} max={1000} value={v.maxGpsAccuracyMeters} onChange={(e) => set("maxGpsAccuracyMeters", num(e))} invalid={!!errors.maxGpsAccuracyMeters} /></Field>
        </div>
        <Button type="button" variant="ghost" onClick={useMyLocation} disabled={locating} data-testid="use-my-location">{locating ? <Loader2 className="h-5 w-5 animate-spin" /> : <LocateFixed className="h-5 w-5" />}{locating ? t("locating") : t("useMyLocation")}</Button>
      </section>

      <section className={card}>
        <h2 className="text-xl font-semibold">{t("defaultsSection")}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {win("defaultCheckInOpensMinutesBefore", tg("inOpens"))}{win("defaultCheckInClosesMinutesAfter", tg("inCloses"))}{win("defaultCheckOutOpensMinutesBefore", tg("outOpens"))}{win("defaultCheckOutClosesMinutesAfter", tg("outCloses"))}
        </div>
        <Field label={tg("policyTitle")} htmlFor="s-pol" hint={tg(v.defaultCheckOutPolicy === "REQUIRED" ? "policyRequiredHelp" : "policyFlagHelp")}>
          <SelectInput id="s-pol" value={v.defaultCheckOutPolicy} onChange={(e) => set("defaultCheckOutPolicy", e.target.value as SettingsValues["defaultCheckOutPolicy"])}><option value="REQUIRED">{tg("policyRequired")}</option><option value="FLAG_ONLY">{tg("policyFlag")}</option></SelectInput>
        </Field>
      </section>

      <div className="flex justify-end"><Button type="submit" disabled={pending} data-testid="save-settings">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button></div>
    </form>
  );
}

export function SoonLists() {
  const t = useTranslations("att.settings");
  const row = (label: string) => (
    <li key={label} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-sun/60 bg-surface px-4 py-3 opacity-90"><span className="font-display font-semibold">{label}</span><ComingSoon /></li>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className={cn("card space-y-3 p-5 sm:p-6")}><h2 className="text-xl font-semibold">{t("soonTitle")}</h2><ul className="space-y-2" data-testid="soon-attendance">{(["faceId", "guardian", "export", "alerts", "device"] as const).map((k) => row(t(`soon.${k}`)))}</ul></section>
      <section className={cn("card space-y-3 p-5 sm:p-6")}><h2 className="text-xl font-semibold">{t("otherTitle")}</h2><ul className="space-y-2" data-testid="soon-other">{(["profile", "notifications", "payments", "roles"] as const).map((k) => row(t(`other.${k}`)))}</ul></section>
    </div>
  );
}
