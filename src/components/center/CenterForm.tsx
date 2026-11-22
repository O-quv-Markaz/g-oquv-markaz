"use client";

/* eslint-disable @next/next/no-img-element -- the logo is our own already-resized WebP */
import { ImagePlus, Loader2, Plus, Trash2, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { saveCenterAction } from "@/app/actions/center";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { useRouter } from "@/i18n/navigation";
import { LIMITS, LOGO_MAX_BYTES, type CenterInput } from "@/lib/center-core";

export function CenterForm({ initial, logoUrl: initialLogo, fallbackName }: { initial: CenterInput; logoUrl: string | null; fallbackName: string }) {
  const t = useTranslations("ctr");
  const err = useErrorText();
  const router = useRouter();
  const [v, setV] = useState({ ...initial, phones: initial.phones.length ? initial.phones : [""] }); // an empty row to type in; empty rows are dropped on save
  const [logo, setLogo] = useState(initialLogo);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [busyLogo, setBusyLogo] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const set = <K extends keyof CenterInput>(k: K, val: CenterInput[K]) => setV((s) => ({ ...s, [k]: val }));
  const num = (s: string) => (s.trim() === "" ? null : Number(s.replace(",", ".")));

  function save(e: React.FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = await saveCenterAction({ ...v, mapLat: v.mapLat, mapLng: v.mapLng });
      if (!r.ok) { setErrors(r.errors); toast.error(t("fixErrors")); return; }
      setErrors({}); toast.success(t("saved")); router.refresh();
    });
  }
  async function upload(f: File | undefined) {
    if (!f) return;
    if (f.size > LOGO_MAX_BYTES) return void toast.error(t("logoTooLarge"));
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return void toast.error(t("logoBadType")); // the server checks the real bytes again; SVG is never accepted
    setBusyLogo(true);
    const fd = new FormData(); fd.set("file", f);
    const r = await fetch("/api/admin/center/logo", { method: "POST", body: fd });
    setBusyLogo(false);
    if (!r.ok) return void toast.error(t(r.status === 413 ? "logoTooLarge" : "logoBadType"));
    toast.success(t("logoSaved")); setLogo(`/api/brand/logo?v=${Date.now()}`); router.refresh();
  }
  async function removeLogo() {
    setBusyLogo(true);
    await fetch("/api/admin/center/logo", { method: "DELETE" });
    setBusyLogo(false); setLogo(null); toast.success(t("logoRemoved")); router.refresh();
  }
  const text = (k: keyof CenterInput & string, label: string, extra: { max?: number; type?: string; placeholder?: string } = {}) => (
    <Field label={label} error={err(errors[k])} htmlFor={`c-${k}`}><TextInput id={`c-${k}`} type={extra.type ?? "text"} value={String(v[k] ?? "")} maxLength={extra.max} placeholder={extra.placeholder} onChange={(e) => set(k as never, e.target.value as never)} invalid={!!errors[k]} data-testid={`c-${k}`} /></Field>
  );
  const area = (k: "aboutEn" | "aboutUz" | "aboutRu", label: string) => (
    <Field label={label} error={err(errors[k])} htmlFor={`c-${k}`}><textarea id={`c-${k}`} value={v[k]} maxLength={LIMITS.about} rows={4} onChange={(e) => set(k, e.target.value)} data-testid={`c-${k}`} className="w-full rounded-2xl bg-surface-2 px-4 py-3 ring-1 ring-line focus:outline-none focus:ring-4 focus:ring-primary/30" /></Field>
  );
  return (
    <form method="post" onSubmit={save} noValidate className="space-y-5" data-testid="center-form">
      <section className="card space-y-4 p-5 sm:p-6">
        <div><h2 className="text-2xl font-bold">{t("identity")}</h2><p className="mt-1 text-muted">{t("identityHint", { fallback: fallbackName })}</p></div>
        <div className="grid gap-4 sm:grid-cols-2">{text("name", t("name"), { max: LIMITS.name })}{text("tagline", t("tagline"), { max: LIMITS.tagline })}</div>
        <div>
          <p className="mb-1.5 font-display text-sm font-semibold">{t("logo")}</p>
          <div className="flex flex-wrap items-center gap-4">
            <span className="grid h-20 w-20 place-items-center overflow-hidden rounded-3xl bg-surface-2 ring-1 ring-line">{logo ? <img src={logo} alt="" className="h-full w-full object-contain p-1" data-testid="center-logo-preview" /> : <span className="font-display text-3xl font-bold text-primary">{(v.name || fallbackName).charAt(0)}</span>}</span>
            <div className="space-y-1"><div className="flex flex-wrap gap-2">
              <Button type="button" variant="ghost" onClick={() => file.current?.click()} disabled={busyLogo} data-testid="center-logo-btn">{busyLogo ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}{t("logoUpload")}</Button>
              {logo && <Button type="button" variant="ghost" onClick={() => void removeLogo()} disabled={busyLogo} data-testid="center-logo-remove"><X className="h-4 w-4" />{t("logoRemove")}</Button>}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" data-testid="center-logo-input" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
            </div><p className="text-sm text-muted">{t("logoHint")}</p></div>
          </div>
        </div>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <h2 className="text-2xl font-bold">{t("contacts")}</h2>
        <div className="space-y-2"><p className="font-display text-sm font-semibold">{t("phones")}</p>
          {v.phones.map((p, i) => (
            <div key={i} className="flex gap-2"><TextInput value={p} aria-label={t("phoneN", { n: i + 1 })} maxLength={LIMITS.phone} onChange={(e) => set("phones", v.phones.map((x, j) => (j === i ? e.target.value : x)))} data-testid="c-phone" invalid={!!errors.phones} />
              <button type="button" onClick={() => set("phones", v.phones.filter((_, j) => j !== i))} aria-label={t("remove")} className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-pink hover:bg-pink/10"><Trash2 className="h-4 w-4" /></button></div>
          ))}
          {errors.phones && <p className="text-sm text-pink" role="alert">{err(errors.phones)}</p>}
          {v.phones.length < LIMITS.phones && <button type="button" onClick={() => set("phones", [...v.phones, ""])} data-testid="c-add-phone" className="flex items-center gap-1 text-sm font-semibold text-primary"><Plus className="h-4 w-4" />{t("addPhone")}</button>}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">{text("email", t("email"), { max: LIMITS.email, type: "email" })}{text("workingHours", t("hours"), { max: LIMITS.hours, placeholder: t("hoursPlaceholder") })}</div>
        {text("address", t("address"), { max: LIMITS.address })}
        <div className="grid gap-4 sm:grid-cols-2">{text("telegram", "Telegram", { max: LIMITS.link, placeholder: "https://t.me/…" })}{text("instagram", "Instagram", { max: LIMITS.link, placeholder: "https://instagram.com/…" })}{text("youtube", "YouTube", { max: LIMITS.link, placeholder: "https://youtube.com/…" })}{text("facebook", "Facebook", { max: LIMITS.link, placeholder: "https://facebook.com/…" })}</div>
        <div className="grid gap-4 sm:grid-cols-3">
          {text("mapLink", t("mapLink"), { max: LIMITS.link, placeholder: "https://maps.google.com/…" })}
          <Field label={t("lat")} error={err(errors.mapLat)} htmlFor="c-lat" hint={t("coordsHint")}><TextInput id="c-lat" inputMode="decimal" value={v.mapLat ?? ""} onChange={(e) => set("mapLat", num(e.target.value))} data-testid="c-lat" invalid={!!errors.mapLat} /></Field>
          <Field label={t("lng")} error={err(errors.mapLng)} htmlFor="c-lng"><TextInput id="c-lng" inputMode="decimal" value={v.mapLng ?? ""} onChange={(e) => set("mapLng", num(e.target.value))} data-testid="c-lng" invalid={!!errors.mapLng} /></Field>
        </div>
      </section>

      <section className="card space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-2xl font-bold">{t("about")}</h2><span className="flex items-center gap-2 text-sm text-muted">{t("landingEditor")} <ComingSoon /></span></div>
        {area("aboutEn", "English")}{area("aboutUz", "Oʻzbekcha")}{area("aboutRu", "Русский")}
      </section>
      <Button type="submit" disabled={pending} data-testid="center-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
    </form>
  );
}
