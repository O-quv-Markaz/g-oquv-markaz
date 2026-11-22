"use client";

import { CalendarOff, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteHolidayAction, previewHolidayAction, saveHolidayAction } from "@/app/actions/holidays";
import { ConfirmDialog, EmptyState } from "@/components/admin/common";
import { Field, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";

interface H { id: string; name: string; startDate: string; endDate: string }
const blank = { name: "", startDate: "", endDate: "" };

export function HolidaysView({ holidays, today }: { holidays: H[]; today: string }) {
  const t = useTranslations("hol");
  const err = useErrorText();
  const router = useRouter();
  const locale = useLocale();
  const [edit, setEdit] = useState<{ id: string | null; v: typeof blank } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<{ affected: number } | null>(null);
  const [del, setDel] = useState<H | null>(null);
  const [pending, start] = useTransition();
  const fmt = (k: string) => new Intl.DateTimeFormat(locale === "uz" ? "uz-Latn-UZ" : locale === "ru" ? "ru-RU" : "en-GB", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(`${k}T00:00:00Z`));
  const range = (h: H) => (h.startDate === h.endDate ? fmt(h.startDate) : `${fmt(h.startDate)} – ${fmt(h.endDate)}`);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    start(async () => {
      const body = { ...edit.v, endDate: edit.v.endDate || edit.v.startDate };
      const pre = await previewHolidayAction(body);
      if (!pre.ok) return void setErrors(pre.errors);
      setErrors({});
      if (pre.affected > 0 && body.startDate <= today) return void setConfirm({ affected: pre.affected }); // past dates with absences: ask first
      await doSave(false);
    });
  }
  async function doSave(confirmed: boolean) {
    if (!edit) return;
    const r = await saveHolidayAction({ ...edit.v, endDate: edit.v.endDate || edit.v.startDate }, edit.id, confirmed);
    if (!r.ok) { setErrors(r.errors); setConfirm(null); return; }
    toast.success(r.removed > 0 ? t("savedRemoved", { n: r.removed }) : t("saved")); setConfirm(null); setEdit(null); router.refresh();
  }
  const add = <Button type="button" onClick={() => { setErrors({}); setEdit({ id: null, v: blank }); }} data-testid="add-holiday"><Plus className="h-5 w-5" />{t("add")}</Button>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-2xl font-bold">{t("title")}</h2><p className="text-muted">{t("subtitle")}</p></div>{add}</div>
      {holidays.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} action={add} mood="happy" /> : (
        <ul className="space-y-2" data-testid="holiday-list">{holidays.map((h) => (
          <li key={h.id} className="card flex flex-wrap items-center gap-3 p-4" data-testid="holiday-row"><span className="grid h-11 w-11 place-items-center rounded-2xl bg-sun/30 text-[#8a6100]"><CalendarOff className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1"><span className="block font-display font-semibold" data-testid="holiday-name">{h.name}</span><span className="text-sm text-muted">{range(h)}</span></span>
            <button type="button" aria-label={t("edit")} onClick={() => { setErrors({}); setEdit({ id: h.id, v: { name: h.name, startDate: h.startDate, endDate: h.endDate } }); }} className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="edit-holiday"><Pencil className="h-4 w-4" /></button>
            <button type="button" aria-label={t("delete")} onClick={() => setDel(h)} className="grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10" data-testid="delete-holiday"><Trash2 className="h-4 w-4" /></button></li>))}</ul>
      )}
      <Modal open={!!edit && !confirm} onClose={() => !pending && setEdit(null)} title={edit?.id ? t("editTitle") : t("addTitle")}>
        {edit && (
          <form onSubmit={submit} method="post" className="space-y-4" noValidate>
            <Field label={t("name")} error={err(errors.name)} htmlFor="h-name"><TextInput id="h-name" value={edit.v.name} maxLength={80} onChange={(e) => setEdit({ ...edit, v: { ...edit.v, name: e.target.value } })} data-testid="h-name" invalid={!!errors.name} autoFocus /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("from")} error={err(errors.startDate)} htmlFor="h-from"><TextInput id="h-from" type="date" value={edit.v.startDate} onChange={(e) => setEdit({ ...edit, v: { ...edit.v, startDate: e.target.value, endDate: edit.v.endDate || e.target.value } })} data-testid="h-from" invalid={!!errors.startDate} /></Field>
              <Field label={t("to")} error={err(errors.endDate)} htmlFor="h-to" hint={t("toHint")}><TextInput id="h-to" type="date" value={edit.v.endDate} onChange={(e) => setEdit({ ...edit, v: { ...edit.v, endDate: e.target.value } })} data-testid="h-to" invalid={!!errors.endDate} /></Field>
            </div>
            {errors.form && <p className="text-sm text-pink" role="alert">{err(errors.form)}</p>}
            <p className="text-sm text-muted">{t("tzNote")}</p>
            <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setEdit(null)}>{t("cancel")}</Button><Button type="submit" disabled={pending} data-testid="h-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("save")}</Button></div>
          </form>
        )}
      </Modal>
      <ConfirmDialog open={!!confirm} onClose={() => setConfirm(null)} title={t("confirmTitle")} text={t("confirmText", { n: confirm?.affected ?? 0 })} confirmLabel={t("confirmYes")} danger onConfirm={() => doSave(true)} />
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} title={t("deleteTitle")} text={t("deleteText")} confirmLabel={t("delete")} danger
        onConfirm={async () => { if (del) { const r = await deleteHolidayAction(del.id); if (r.ok) { toast.success(t("deleted")); router.refresh(); } } setDel(null); }} />
    </div>
  );
}
