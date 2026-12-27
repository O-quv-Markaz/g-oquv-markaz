"use client";

import { TelegramCodeButton } from "./TelegramCodeButton";
import { Check, KeyRound, Loader2, Plus, UserX } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createStaffAction, resetStaffPasswordAction, setStaffActiveAction } from "@/app/actions/admin/staff";
import { ConfirmDialog, CopyButton, PageHeader } from "@/components/admin/common";
import { Field, PhoneInput, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";

interface Staff { id: string; fullName: string; phone: string; email: string | null; role: string; status: string; lastLoginAt: string | null; verified: boolean; telegram: boolean }
export type Matrix = { key: string; admin: "full" | "limited" | "none"; teacher: "full" | "limited" | "none"; student: "full" | "limited" | "none" }[];

export function UsersView({ staff, matrix, meId }: { staff: Staff[]; matrix: Matrix; meId: string }) {
  const t = useTranslations("tg.users"); const router = useRouter(); const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false), [form, setForm] = useState({ fullName: "", phone: "", email: "", role: "TEACHER" }), [err, setErr] = useState("");
  const [temp, setTemp] = useState<{ name: string; password: string } | null>(null), [reset, setReset] = useState<Staff | null>(null);
  const errText = (c: string) => (t.has(`err.${c}` as never) ? t(`err.${c}` as never) : t("err.generic"));
  const create = (e: React.FormEvent) => { e.preventDefault(); start(async () => { const r = await createStaffAction(form); if (!r.ok) return void setErr(r.code); setAdding(false); setErr(""); setTemp({ name: form.fullName, password: r.tempPassword }); setForm({ fullName: "", phone: "", email: "", role: "TEACHER" }); router.refresh(); }); };
  const toggle = (s: Staff) => start(async () => { const r = await setStaffActiveAction(s.id, s.status !== "ACTIVE"); if (!r.ok) return void toast.error(errText(r.code)); toast.success(s.status === "ACTIVE" ? t("deactivated") : t("activated")); router.refresh(); });
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} actions={<Button type="button" onClick={() => { setErr(""); setAdding(true); }} data-testid="add-staff"><Plus className="h-5 w-5" />{t("add")}</Button>} />
      <div className="card overflow-x-auto"><table className="w-full min-w-[720px] text-left text-sm" data-testid="staff-table">
        <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("name")}</th><th className="p-3">{t("role")}</th><th className="p-3">{t("status")}</th><th className="p-3">{t("telegram")}</th><th className="p-3"><span className="sr-only">{t("actions")}</span></th></tr></thead>
        <tbody>{staff.map((s) => (
          <tr key={s.id} className="border-t border-line/60" data-testid="staff-row" data-role={s.role}>
            <td className="p-3"><span className="font-semibold">{s.fullName}</span><span className="block text-xs text-muted">{formatUzPhone(s.phone)}{s.email ? ` · ${s.email}` : ""}</span></td>
            <td className="p-3">{t(`roles.${s.role}` as never)}</td>
            <td className="p-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${s.status === "ACTIVE" ? "bg-mint/25 text-[#0f7a4f]" : "bg-pink/15 text-pink"}`}>{s.status === "ACTIVE" ? t("active") : t("inactive")}</span></td>
            <td className="p-3">{s.telegram ? <Check className="h-4 w-4 text-[#0f7a4f]" aria-label={t("linked")} /> : <span className="text-muted">–</span>}</td>
            <td className="whitespace-nowrap p-3 text-right">{s.id !== meId && (<>
              {s.status === "ACTIVE" && <TelegramCodeButton userId={s.id} name={s.fullName} compact />}
              <button type="button" onClick={() => setReset(s)} aria-label={t("reset")} title={t("reset")} className="inline-grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="reset-staff"><KeyRound className="h-4 w-4" /></button>
              <button type="button" onClick={() => toggle(s)} disabled={pending} aria-label={s.status === "ACTIVE" ? t("deactivate") : t("activate")} title={s.status === "ACTIVE" ? t("deactivate") : t("activate")} className="inline-grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10" data-testid="toggle-staff">{s.status === "ACTIVE" ? <UserX className="h-4 w-4" /> : <Check className="h-4 w-4" />}</button></>)}</td></tr>))}</tbody></table></div>
      <section className="card mt-6 overflow-x-auto p-5"><h2 className="mb-1 text-xl font-semibold">{t("matrix")}</h2><p className="mb-3 text-sm text-muted">{t("matrixNote")}</p>
        <table className="w-full min-w-[520px] text-left text-sm" data-testid="matrix"><thead className="text-muted"><tr><th className="py-1.5">{t("area")}</th><th>{t("roles.ADMIN")}</th><th>{t("roles.TEACHER")}</th><th>{t("roles.STUDENT")}</th></tr></thead>
          <tbody>{matrix.map((r) => <tr key={r.key} className="border-t border-line/60"><td className="py-1.5 font-semibold">{t(`areas.${r.key}` as never)}</td>{(["admin", "teacher", "student"] as const).map((k) => <td key={k} data-level={r[k]}>{t(`level.${r[k]}` as never)}</td>)}</tr>)}</tbody></table></section>
      <Modal open={adding} onClose={() => !pending && setAdding(false)} title={t("add")}>
        <form onSubmit={create} noValidate className="space-y-4" data-testid="staff-form">
          <Field label={t("fullName")} htmlFor="u-name"><TextInput id="u-name" value={form.fullName} maxLength={80} onChange={(e) => setForm({ ...form, fullName: e.target.value })} data-testid="u-name" autoFocus /></Field>
          <Field label={t("phone")} htmlFor="u-phone"><PhoneInput id="u-phone" value={form.phone} onChange={(v) => setForm({ ...form, phone: v })} data-testid="u-phone" /></Field>
          <Field label={t("email")} htmlFor="u-email" optional><TextInput id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="u-email" /></Field>
          <Field label={t("role")} htmlFor="u-role"><SelectInput id="u-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} data-testid="u-role"><option value="TEACHER">{t("roles.TEACHER")}</option><option value="ADMIN">{t("roles.ADMIN")}</option></SelectInput></Field>
          {err && <p className="text-sm text-pink" role="alert" data-testid="u-error">{errText(err)}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setAdding(false)}>{t("cancel")}</Button><Button type="submit" disabled={pending} data-testid="u-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("create")}</Button></div>
        </form>
      </Modal>
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} title={t("resetTitle")} text={t("resetText", { name: reset?.fullName ?? "" })} confirmLabel={t("reset")} danger
        onConfirm={async () => { if (!reset) return; const r = await resetStaffPasswordAction(reset.id); if (r.ok) setTemp({ name: reset.fullName, password: r.tempPassword }); else toast.error(errText(r.code)); setReset(null); }} />
      <Modal open={!!temp} onClose={() => setTemp(null)} title={t("tempTitle")}>
        {temp && <div className="space-y-4" data-testid="temp-password"><p>{t("tempText", { name: temp.name })}</p><div className="flex items-center gap-2 rounded-2xl bg-surface-2 p-3"><code className="flex-1 select-all break-all font-mono text-lg" data-testid="temp-password-value">{temp.password}</code><CopyButton value={temp.password} /></div><p className="text-sm text-muted">{t("tempNote")}</p><div className="flex justify-end"><Button type="button" onClick={() => setTemp(null)}>{t("done")}</Button></div></div>}
      </Modal>
    </>
  );
}
