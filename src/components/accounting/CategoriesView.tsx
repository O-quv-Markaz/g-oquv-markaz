"use client";

import { Check, Loader2, Lock, Pencil, Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { createCategoryAction, renameCategoryAction, setCategoryActiveAction } from "@/app/actions/expenses";
import { PageHeader } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { Pill, useCatLabel, useErr } from "./bits";

interface Cat { id: string; key: string | null; name: string | null; isDefault: boolean; isActive: boolean; used: number }
export function CategoriesView({ categories }: { categories: Cat[] }) {
  const t = useTranslations("acc"); const e = useErr(); const label = useCatLabel(); const router = useRouter();
  const [edit, setEdit] = useState<{ id: string | null; name: string } | null>(null), [err, setErr] = useState(""), [pending, start] = useTransition();
  const submit = (ev: React.FormEvent) => { ev.preventDefault(); if (!edit) return; start(async () => { const r = edit.id ? await renameCategoryAction(edit.id, edit.name) : await createCategoryAction(edit.name); if (!r.ok) return void setErr(r.code); toast.success(t("cat.saved")); setEdit(null); setErr(""); router.refresh(); }); };
  const toggle = (c: Cat) => start(async () => { const r = await setCategoryActiveAction(c.id, !c.isActive); if (!r.ok) return void toast.error(e(r.code) ?? ""); toast.success(c.isActive ? t("cat.deactivated") : t("cat.activated")); router.refresh(); });
  return (
    <>
      <PageHeader title={t("cat.title")} subtitle={t("cat.subtitle")} back={<Link href="/admin/expenses" className="text-sm font-semibold text-primary">← {t("exp.title")}</Link>}
        actions={<Button type="button" onClick={() => { setErr(""); setEdit({ id: null, name: "" }); }} data-testid="add-category"><Plus className="h-5 w-5" />{t("cat.add")}</Button>} />
      <ul className="space-y-2" data-testid="category-list">{categories.map((c) => (
        <li key={c.id} className="card flex flex-wrap items-center gap-3 p-4" data-testid="category-row" data-key={c.key ?? ""}>
          <span className="min-w-0 flex-1"><span className="block font-display font-semibold" data-testid="category-name">{label(c)}</span>
            <span className="text-xs text-muted">{c.key === "salaries" ? t("cat.systemNote") : c.isDefault ? t("cat.defaultNote") : t("cat.customNote")} · {t("cat.used", { n: c.used })}</span></span>
          <Pill status={c.isActive ? "ACTIVE" : "VOIDED"} label={c.isActive ? t("cat.active") : t("cat.inactive")} />
          {c.isDefault ? <span className="grid h-9 w-9 place-items-center text-muted" title={t("cat.locked")}><Lock className="h-4 w-4" /><span className="sr-only">{t("cat.locked")}</span></span> : (<>
            <button type="button" aria-label={t("cat.rename")} onClick={() => { setErr(""); setEdit({ id: c.id, name: c.name ?? "" }); }} className="grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="rename-category"><Pencil className="h-4 w-4" /></button>
            <button type="button" aria-label={c.isActive ? t("cat.deactivate") : t("cat.activate")} onClick={() => toggle(c)} disabled={pending} className="grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-surface-2" data-testid="toggle-category">{c.isActive ? <X className="h-4 w-4" /> : <Check className="h-4 w-4" />}</button></>)}
        </li>))}</ul>
      <Modal open={!!edit} onClose={() => !pending && setEdit(null)} title={edit?.id ? t("cat.rename") : t("cat.add")}>
        {edit && <form onSubmit={submit} noValidate className="space-y-4">
          <Field label={t("cat.name")} htmlFor="c-name" error={e(err)}><TextInput id="c-name" value={edit.name} maxLength={80} onChange={(x) => setEdit({ ...edit, name: x.target.value })} invalid={!!err} data-testid="c-name" autoFocus /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setEdit(null)}>{t("cancel")}</Button><Button type="submit" disabled={pending} data-testid="c-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("save")}</Button></div>
        </form>}
      </Modal>
    </>
  );
}
