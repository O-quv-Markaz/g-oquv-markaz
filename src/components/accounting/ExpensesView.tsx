"use client";

import { BarChart3, Download, Loader2, Pencil, Plus, Receipt, Tags, Ban } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { createExpenseAction, editExpenseAction, voidExpenseAction } from "@/app/actions/expenses";
import { ClearFilters, EmptyState, FilterSelect, PageHeader, Pagination, SearchBox, useUrlFilters } from "@/components/admin/common";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { CategoryBars } from "./CategoryBars";
import { MethodSelect, MoneyInput, Pill, ReasonDialog, useCatLabel, useDate, useErr, useMoney } from "./bits";

interface Row { id: string; date: string; amount: number; payee: string; method: string; note: string; status: string; voidReason: string | null; hasAttachment: boolean; payrollStatementId: string | null; category: { id: string; key: string | null; name: string | null }; createdBy: { fullName: string } }
interface Cat { id: string; key: string | null; name: string | null; isActive: boolean }
interface Props { rows: Row[]; total: number; page: number; pages: number; totals: { amount: number; count: number }; byCategory: { categoryId: string; key: string | null; name: string | null; amount: number }[]; categories: Cat[]; today: string; filters: { from: string; to: string }; filtered: boolean }
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);

export function ExpensesView({ rows, total, page, pages, totals, byCategory, categories, today, filters, filtered }: Props) {
  const t = useTranslations("acc"); const e = useErr(); const money = useMoney(); const date = useDate(); const cat = useCatLabel(); const locale = useLocale();
  const router = useRouter(); const sp = useUrlFilters();
  const [adding, setAdding] = useState(false), [edit, setEdit] = useState<Row | null>(null), [voiding, setVoiding] = useState<Row | null>(null), [chart, setChart] = useState(false);
  const q = new URLSearchParams(sp.params.toString()); q.delete("page"); q.set("locale", locale);
  const usable = categories.filter((c) => c.isActive && c.key !== "salaries");
  const add = <Button type="button" onClick={() => setAdding(true)} data-testid="add-expense"><Plus className="h-5 w-5" />{t("exp.add")}</Button>;
  return (
    <>
      <PageHeader title={t("exp.title")} subtitle={t("exp.subtitle")} actions={<div className="flex flex-wrap gap-2">
        <Link href="/admin/expenses/categories" data-testid="categories-link"><Button type="button" variant="ghost"><Tags className="h-4 w-4" />{t("cat.manage")}</Button></Link>
        <a href={`/api/expenses/export?${q}&format=xlsx`} download data-testid="expenses-export-xlsx"><Button type="button" variant="ghost"><Download className="h-4 w-4" />Excel</Button></a>
        <a href={`/api/expenses/export?${q}&format=csv`} download data-testid="expenses-export-csv"><Button type="button" variant="ghost"><Download className="h-4 w-4" />CSV</Button></a>{add}</div>} />
      <div className="mb-4 flex flex-wrap items-center gap-3" data-testid="expense-filters">
        <SearchBox placeholder={t("exp.search")} />
        <FilterSelect param="category" label={t("exp.category")} options={[{ value: "", label: t("exp.allCategories") }, ...categories.map((c) => ({ value: c.id, label: cat(c) }))]} />
        <FilterSelect param="method" label={t("exp.method")} options={[{ value: "", label: t("exp.allMethods") }, ...["CASH", "CARD", "BANK_TRANSFER", "OTHER"].map((m) => ({ value: m, label: t(`method.${m}` as never) }))]} />
        <FilterSelect param="status" label={t("exp.status")} options={[{ value: "", label: t("exp.allStatuses") }, { value: "ACTIVE", label: t("exp.st.ACTIVE") }, { value: "VOIDED", label: t("exp.st.VOIDED") }]} />
        <form method="get" className="flex flex-wrap items-center gap-2" onSubmit={(ev) => { ev.preventDefault(); const f = new FormData(ev.currentTarget); sp.set({ from: String(f.get("from") ?? ""), to: String(f.get("to") ?? "") }); }}>
          <TextInput type="date" name="from" defaultValue={filters.from} aria-label={t("exp.from")} className="!w-auto" data-testid="exp-from" /><TextInput type="date" name="to" defaultValue={filters.to} aria-label={t("exp.to")} className="!w-auto" data-testid="exp-to" />
          <Button type="submit" variant="ghost" data-testid="exp-apply">{t("apply")}</Button>
        </form>
        {filtered && <ClearFilters />}
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <div className="card p-4" data-testid="expense-total"><p className="text-sm text-muted">{t("exp.totalActive")}</p><p className="font-display text-2xl font-bold" data-testid="expense-total-amount">{money(totals.amount)}</p><p className="text-xs text-muted">{t("exp.count", { n: totals.count })} · {t("exp.totalNote")}</p></div>
        <div className="card p-4"><button type="button" onClick={() => setChart((v) => !v)} className="flex w-full items-center justify-between font-display font-semibold" aria-expanded={chart} data-testid="toggle-category-chart"><span className="flex items-center gap-2"><BarChart3 className="h-5 w-5 text-primary" />{t("exp.byCategory")}</span><span className="text-sm text-primary">{chart ? t("exp.hide") : t("exp.show")}</span></button>
          {chart && (byCategory.length ? <div className="mt-3"><CategoryBars data={byCategory.map((b) => ({ name: cat(b), amount: b.amount }))} /></div> : <p className="mt-3 text-sm text-muted">{t("exp.noData")}</p>)}</div>
      </div>
      {rows.length === 0 ? <EmptyState title={filtered ? t("exp.emptyFiltered") : t("exp.empty")} text={t("exp.emptyText")} action={filtered ? undefined : add} mood="thinking" /> : (
        <>
          <div className="card overflow-x-auto"><table className="w-full min-w-[860px] text-left text-sm" data-testid="expense-table">
            <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("exp.date")}</th><th className="p-3">{t("exp.category")}</th><th className="p-3">{t("exp.payee")}</th><th className="p-3">{t("exp.method")}</th><th className="p-3 text-right">{t("exp.amount")}</th><th className="p-3">{t("exp.status")}</th><th className="p-3"><span className="sr-only">{t("actions")}</span></th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id} className={`border-t border-line/60 ${r.status === "VOIDED" ? "text-muted line-through decoration-1" : ""}`} data-testid="expense-row" data-status={r.status}>
                <td className="whitespace-nowrap p-3">{date(r.date)}</td><td className="p-3" data-testid="expense-category">{cat(r.category)}</td>
                <td className="p-3"><span className="font-semibold">{r.payee || "–"}</span>{r.note && <span className="block max-w-xs truncate text-xs text-muted no-underline">{r.note}</span>}{r.voidReason && <span className="block text-xs text-pink no-underline">{t("exp.voidReason")}: {r.voidReason}</span>}</td>
                <td className="p-3">{t(`method.${r.method}` as never)}</td><td className="whitespace-nowrap p-3 text-right font-semibold" data-testid="expense-amount">{money(r.amount)}</td>
                <td className="p-3"><Pill status={r.status} label={t(`exp.st.${r.status}` as never)} />{r.payrollStatementId && <span className="ml-1 text-xs text-muted">{t("exp.payroll")}</span>}</td>
                <td className="whitespace-nowrap p-3 text-right no-underline">
                  {r.hasAttachment && <a href={`/api/expenses/${r.id}/attachment`} target="_blank" rel="noreferrer" aria-label={t("exp.receipt")} className="inline-grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="expense-receipt"><Receipt className="h-4 w-4" /></a>}
                  {r.status === "ACTIVE" && !r.payrollStatementId && (<>
                    <button type="button" aria-label={t("exp.edit")} onClick={() => setEdit(r)} className="inline-grid h-9 w-9 place-items-center rounded-xl text-primary hover:bg-primary/10" data-testid="edit-expense"><Pencil className="h-4 w-4" /></button>
                    <button type="button" aria-label={t("exp.void")} onClick={() => setVoiding(r)} className="inline-grid h-9 w-9 place-items-center rounded-xl text-pink hover:bg-pink/10" data-testid="void-expense"><Ban className="h-4 w-4" /></button></>)}
                </td></tr>))}</tbody></table></div>
          <Pagination page={page} pages={pages} total={total} />
        </>
      )}
      <ExpenseForm open={adding} onClose={() => setAdding(false)} cats={usable} today={today} onDone={() => { setAdding(false); router.refresh(); }} />
      <EditForm row={edit} cats={categories.filter((c) => c.isActive || c.id === edit?.category.id).filter((c) => c.key !== "salaries")} onClose={() => setEdit(null)} onDone={() => { setEdit(null); router.refresh(); }} />
      <ReasonDialog open={!!voiding} onClose={() => setVoiding(null)} title={t("exp.voidTitle")} text={t("exp.voidText")} confirmLabel={t("exp.void")} testid="void-expense-reason"
        onSubmit={async (reason) => { if (!voiding) return null; const r = await voidExpenseAction(voiding.id, reason); if (!r.ok) return r.code; toast.success(t("exp.voided")); setVoiding(null); router.refresh(); return null; }} />
    </>
  );
}

function ExpenseForm({ open, onClose, cats, today, onDone }: { open: boolean; onClose: () => void; cats: Cat[]; today: string; onDone: () => void }) {
  const t = useTranslations("acc"); const e = useErr(); const cat = useCatLabel();
  const blank = { date: today, amount: null as number | null, categoryId: "", payee: "", method: "CASH", note: "" };
  const [v, setV] = useState(blank), [file, setFile] = useState<File | null>(null), [err, setErr] = useState<Record<string, string>>({}), [pending, start] = useTransition();
  const key = useRef(newKey()); const fileRef = useRef<HTMLInputElement>(null);
  const set = (p: Partial<typeof blank>) => setV((x) => ({ ...x, ...p }));
  function submit(ev: React.FormEvent) {
    ev.preventDefault();
    start(async () => {
      let attachmentPath: string | null = null;
      if (file) {
        if (file.size > 5 * 1024 * 1024) return void setErr({ file: "tooLarge" });
        const fd = new FormData(); fd.set("file", file);
        const up = await fetch("/api/expenses/upload", { method: "POST", body: fd }).then((r) => r.json()).catch(() => ({ error: "generic" }));
        if (!up.ok) return void setErr({ file: up.error ?? "badFile" });
        attachmentPath = up.key;
      }
      const r = await createExpenseAction({ ...v, amount: v.amount ?? 0, attachmentPath }, key.current);
      if (!r.ok) { const f = r.code === "amountInvalid" ? "amount" : r.code === "dateInvalid" || r.code === "dateFuture" ? "date" : r.code === "categoryRequired" || r.code === "categoryInvalid" || r.code === "systemCategory" ? "categoryId" : r.code === "badFile" ? "file" : "form"; return void setErr({ [f]: r.code }); }
      toast.success(t("exp.added")); setV(blank); setFile(null); setErr({}); key.current = newKey(); if (fileRef.current) fileRef.current.value = ""; onDone();
    });
  }
  return (
    <Modal open={open} onClose={() => !pending && onClose()} title={t("exp.add")}>
      <form onSubmit={submit} noValidate className="space-y-4" data-testid="expense-form">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("exp.date")} htmlFor="e-date" error={e(err.date)}><TextInput id="e-date" type="date" value={v.date} max={today} onChange={(x) => set({ date: x.target.value })} invalid={!!err.date} data-testid="e-date" /></Field>
          <Field label={t("exp.amount")} htmlFor="e-amount" error={e(err.amount)} hint={t("exp.uzs")}><MoneyInput id="e-amount" value={v.amount} onChange={(n) => set({ amount: n })} invalid={!!err.amount} data-testid="e-amount" /></Field>
          <Field label={t("exp.category")} htmlFor="e-cat" error={e(err.categoryId)}><SelectInput id="e-cat" value={v.categoryId} onChange={(x) => set({ categoryId: x.target.value })} data-testid="e-category"><option value="">{t("exp.pick")}</option>{cats.map((c) => <option key={c.id} value={c.id}>{cat(c)}</option>)}</SelectInput></Field>
          <Field label={t("exp.method")} htmlFor="e-method"><MethodSelect id="e-method" value={v.method} onChange={(m) => set({ method: m })} /></Field>
        </div>
        <Field label={t("exp.payee")} htmlFor="e-payee" optional><TextInput id="e-payee" value={v.payee} maxLength={120} onChange={(x) => set({ payee: x.target.value })} data-testid="e-payee" /></Field>
        <Field label={t("exp.note")} htmlFor="e-note" optional><TextInput id="e-note" value={v.note} maxLength={500} onChange={(x) => set({ note: x.target.value })} data-testid="e-note" /></Field>
        <Field label={t("exp.receiptFile")} htmlFor="e-file" optional error={e(err.file)} hint={t("exp.receiptHint")}><input ref={fileRef} id="e-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(x) => { setFile(x.target.files?.[0] ?? null); setErr((o) => ({ ...o, file: "" })); }} className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:font-semibold file:text-primary" data-testid="e-file" /></Field>
        {err.form && <p className="text-sm text-pink" role="alert">{e(err.form)}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button type="submit" disabled={pending} data-testid="e-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("save")}</Button></div>
      </form>
    </Modal>
  );
}

function EditForm({ row, cats, onClose, onDone }: { row: Row | null; cats: Cat[]; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("acc"); const e = useErr(); const cat = useCatLabel();
  const [v, setV] = useState({ note: "", categoryId: "", payee: "" }), [file, setFile] = useState<File | null>(null), [removeFile, setRemove] = useState(false), [err, setErr] = useState(""), [pending, start] = useTransition(), [seen, setSeen] = useState<string | null>(null);
  if (row && seen !== row.id) { setSeen(row.id); setV({ note: row.note, categoryId: row.category.id, payee: row.payee }); setFile(null); setRemove(false); setErr(""); }
  function submit(ev: React.FormEvent) {
    ev.preventDefault(); if (!row) return;
    start(async () => {
      let attachment = removeFile ? "remove" : "keep";
      if (file) { const fd = new FormData(); fd.set("file", file); const up = await fetch("/api/expenses/upload", { method: "POST", body: fd }).then((r) => r.json()).catch(() => ({ error: "generic" })); if (!up.ok) return void setErr(up.error ?? "badFile"); attachment = up.key; }
      const r = await editExpenseAction(row.id, { ...v, attachment });
      if (!r.ok) return void setErr(r.code);
      toast.success(t("exp.saved")); onDone();
    });
  }
  return (
    <Modal open={!!row} onClose={() => !pending && onClose()} title={t("exp.edit")}>
      {row && <form onSubmit={submit} noValidate className="space-y-4" data-testid="expense-edit-form">
        <p className="rounded-2xl bg-surface-2 p-3 text-sm text-muted">{t("exp.editNote")}</p>
        <Field label={t("exp.category")} htmlFor="x-cat"><SelectInput id="x-cat" value={v.categoryId} onChange={(x) => setV({ ...v, categoryId: x.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{cat(c)}</option>)}</SelectInput></Field>
        <Field label={t("exp.payee")} htmlFor="x-payee" optional><TextInput id="x-payee" value={v.payee} maxLength={120} onChange={(x) => setV({ ...v, payee: x.target.value })} /></Field>
        <Field label={t("exp.note")} htmlFor="x-note" optional><TextInput id="x-note" value={v.note} maxLength={500} onChange={(x) => setV({ ...v, note: x.target.value })} data-testid="x-note" /></Field>
        <Field label={t("exp.receiptFile")} htmlFor="x-file" optional hint={row.hasAttachment ? t("exp.hasReceipt") : t("exp.receiptHint")}>
          <input id="x-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(x) => setFile(x.target.files?.[0] ?? null)} className="block w-full text-sm file:mr-3 file:rounded-xl file:border-0 file:bg-primary/10 file:px-3 file:py-2 file:font-semibold file:text-primary" />
          {row.hasAttachment && <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={removeFile} onChange={(x) => setRemove(x.target.checked)} />{t("exp.removeReceipt")}</label>}</Field>
        {err && <p className="text-sm text-pink" role="alert">{e(err)}</p>}
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t("cancel")}</Button><Button type="submit" disabled={pending} data-testid="x-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("save")}</Button></div>
      </form>}
    </Modal>
  );
}
