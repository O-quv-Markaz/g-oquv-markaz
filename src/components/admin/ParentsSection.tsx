"use client";

import { Loader2, Plus, ShieldCheck } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addParentAction, disconnectParentAction, reconnectParentAction, resetParentPasswordAction } from "@/app/actions/admin/parents";
import { Field, PhoneInput, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import type { ParentRow } from "@/lib/parent-db";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog, Section, StatusBadge, TempPasswordModal } from "./common";
import { TelegramCodeButton } from "./TelegramCodeButton";

const RELATIONS = ["FATHER", "MOTHER", "GUARDIAN"] as const;

/** The parents of one student. Admin: add / disconnect / reconnect / new password. Teacher: a read-only list (the server decides if they see it at all). */
export function ParentsSection({ studentId, rows, canManage, guardianPhone }: { studentId: string; rows: ParentRow[]; canManage: boolean; guardianPhone: string | null }) {
  const t = useTranslations("par.admin");
  const tt = useTranslations("admin.teachersPage");
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ fullName: "", phone: "", relation: "FATHER" as (typeof RELATIONS)[number] });
  const [error, setError] = useState<string | undefined>();
  const [temp, setTemp] = useState<{ phone: string; password: string; name: string } | null>(null);
  const [off, setOff] = useState<ParentRow | null>(null);
  const [reset, setReset] = useState<ParentRow | null>(null);
  const errText = (code: string) => t(`err.${code}` as never);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    start(async () => {
      const r = await addParentAction(studentId, form);
      if (!r.ok) return setError(errText(r.code));
      toast.success(t(r.created ? "toast.created" : "toast.attached"));
      setOpen(false);
      if (r.tempPassword) setTemp({ phone: form.phone, password: r.tempPassword, name: form.fullName });
      router.refresh();
    });
  }
  const act = (fn: () => Promise<{ ok: boolean; code?: string }>, okKey: string) => start(async () => {
    const r = await fn();
    if (r.ok) { toast.success(t(okKey as never)); router.refresh(); } else toast.error(errText(r.code ?? "forbidden"));
  });

  return (
    <Section title={t("title")} action={canManage ? <Button type="button" onClick={() => { setForm({ fullName: "", phone: guardianPhone ? formatUzPhone(guardianPhone) : "", relation: "FATHER" }); setError(undefined); setOpen(true); }} data-testid="add-parent"><Plus className="h-4 w-4" />{t("add")}</Button> : undefined}>
      <p className="mb-3 flex items-start gap-2 text-sm text-muted"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{t("hint")}</p>
      {rows.length === 0 ? <p className="text-muted" data-testid="parents-empty">{t("none")}</p> : (
        <ul className="divide-y divide-line/70" data-testid="parents-list">
          {rows.map((r) => (
            <li key={r.linkId} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`parent-${r.linkId}`} data-status={r.status}>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 font-display font-semibold">{r.fullName}<span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-bold text-primary">{t(`rel.${r.relation}` as never)}</span>{r.status !== "ACTIVE" && <StatusBadge status="INACTIVE" label={t("disconnected")} />}</p>
                <p className="text-sm text-muted">{formatUzPhone(r.phone)}{canManage && ` · ${t("children", { n: r.children })}${r.telegram ? ` · Telegram` : ""}`}</p>
                {canManage && <p className="text-xs text-muted">{r.status === "ACTIVE" ? t("linked", { by: r.linkedBy ?? "—", date: r.linkedAt.slice(0, 10) }) : t("unlinked", { by: r.disconnectedBy ?? "—", date: (r.disconnectedAt ?? "").slice(0, 10) })}{r.mustChangePassword && ` · ${t("notYet")}`}</p>}
              </div>
              {canManage && (
                <div className="flex flex-wrap gap-2">
                  {r.status === "ACTIVE" ? (<>
                    <TelegramCodeButton userId={r.parentId} name={r.fullName} />
                    <Button type="button" variant="ghost" disabled={pending} onClick={() => setReset(r)} data-testid={`reset-${r.linkId}`}>{t("resetPw")}</Button>
                    <Button type="button" variant="ghost" disabled={pending} onClick={() => setOff(r)} data-testid={`off-${r.linkId}`}>{t("disconnect")}</Button>
                  </>) : <Button type="button" variant="ghost" disabled={pending} onClick={() => act(() => reconnectParentAction(r.linkId), "toast.reconnected")} data-testid={`on-${r.linkId}`}>{t("reconnect")}</Button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={open} onClose={() => setOpen(false)} title={t("add")}>
        <form method="post" onSubmit={submit} noValidate className="space-y-4">
          <p className="text-sm text-muted">{t("addHint")}</p>
          <Field label={t("name")} htmlFor="pa-name"><TextInput id="pa-name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} /></Field>
          <Field label={t("phone")} htmlFor="pa-phone"><PhoneInput id="pa-phone" value={form.phone} onChange={(x) => setForm({ ...form, phone: x })} /></Field>
          <Field label={t("relation")} htmlFor="pa-rel">
            <SelectInput id="pa-rel" value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value as (typeof RELATIONS)[number] })}>{RELATIONS.map((k) => <option key={k} value={k}>{t(`rel.${k}` as never)}</option>)}</SelectInput>
          </Field>
          {error && <p role="alert" className="text-sm font-semibold text-pink" data-testid="parent-error">{error}</p>}
          <div className="flex justify-end"><Button type="submit" disabled={pending} data-testid="save-parent">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button></div>
        </form>
      </Modal>
      <ConfirmDialog open={!!off} onClose={() => setOff(null)} danger title={t("disconnect")} text={t("disconnectText", { name: off?.fullName ?? "" })} confirmLabel={t("disconnect")}
        onConfirm={async () => { const r = off!; setOff(null); act(() => disconnectParentAction(r.linkId), "toast.disconnected"); }} />
      <ConfirmDialog open={!!reset} onClose={() => setReset(null)} title={t("resetPw")} text={t("resetText", { name: reset?.fullName ?? "" })} confirmLabel={t("resetPw")}
        onConfirm={async () => {
          const r = reset!; setReset(null);
          const res = await resetParentPasswordAction(r.parentId);
          if (res.ok) { setTemp({ phone: r.phone, password: res.tempPassword, name: r.fullName }); router.refresh(); } else toast.error(errText(res.code));
        }} />
      <TempPasswordModal open={!!temp} onClose={() => setTemp(null)} title={t("temp.title")} text={t("temp.text", { name: temp?.name ?? "" })} phone={temp ? formatUzPhone(temp.phone) : ""} password={temp?.password ?? ""}
        labels={{ phone: tt("temp.phone"), password: tt("temp.password"), warning: tt("temp.warning"), close: tt("temp.close") }} />
    </Section>
  );
}
