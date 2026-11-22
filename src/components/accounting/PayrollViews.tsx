"use client";

import { AlertTriangle, Calculator, Check, Download, Loader2, Printer, Trash2, Undo2, Wallet } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addAdjustmentAction, approvePayrollAction, calculatePayrollAction, markPaidAction, removeAdjustmentAction, unapprovePayrollAction, voidPayoutAction } from "@/app/actions/payroll";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Modal } from "@/components/ui/Modal";
import { Link, useRouter } from "@/i18n/navigation";
import { formatBps } from "@/lib/payroll-core";
import type { StatementView } from "@/lib/payroll-db";
import { MethodSelect, MoneyInput, MonthPicker, Pill, ReasonDialog, useDate, useErr, useMoney, useMonthName } from "./bits";

interface OverviewRow { teacherId: string; teacher: string; hasConfig: boolean; statement: { id: string; status: string; total: number; negative: boolean } | null }
export function PayrollView({ month, maxMonth, rows, totals }: { month: string; maxMonth: string; rows: OverviewRow[]; totals: { all: number; draft: number; approved: number; paid: number } }) {
  const t = useTranslations("acc.pay"); const ta = useTranslations("acc"); const money = useMoney(); const mname = useMonthName(); const router = useRouter(); const locale = useLocale();
  const [pending, start] = useTransition();
  const go = (m: string) => router.replace(`/admin/payroll?month=${m}`);
  const calc = () => start(async () => {
    const r = await calculatePayrollAction(month);
    if (!r.ok) return void toast.error(ta(`err.${r.code}` as never));
    toast.success(t("calculated", { created: r.created, refreshed: r.refreshed, skipped: r.skipped })); if (r.noConfig > 0) toast.message(t("noConfigWarn", { n: r.noConfig })); router.refresh();
  });
  const q = `month=${month}&locale=${locale}`;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={<>
        <MonthPicker value={month} max={maxMonth} onChange={go} />
        <Button type="button" onClick={calc} disabled={pending} data-testid="calculate-payroll">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}{t("calculate")}</Button>
        <a href={`/api/payroll/export?${q}&format=xlsx`} download data-testid="payroll-export-xlsx"><Button type="button" variant="ghost"><Download className="h-4 w-4" />Excel</Button></a>
        <a href={`/api/payroll/export?${q}&format=csv`} download data-testid="payroll-export-csv"><Button type="button" variant="ghost"><Download className="h-4 w-4" />CSV</Button></a></>} />
      <p className="mb-4 text-sm text-muted">{t("for", { month: mname(month, true) })} · {t("calcNote")}</p>
      <div className="mb-4 grid gap-3 sm:grid-cols-4" data-testid="payroll-totals">
        {([["all", totals.all], ["draft", totals.draft], ["approved", totals.approved], ["paid", totals.paid]] as const).map(([k, v]) => <div key={k} className="card p-4"><p className="text-sm text-muted">{t(`tot.${k}` as never)}</p><p className="font-display text-xl font-bold" data-testid={`payroll-total-${k}`}>{money(v)}</p></div>)}
      </div>
      {rows.length === 0 ? <EmptyState title={t("noTeachers")} text={t("noTeachersText")} /> : (
        <div className="card overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm" data-testid="payroll-table">
          <thead className="bg-surface-2 font-display text-muted"><tr><th className="p-3">{t("teacher")}</th><th className="p-3">{t("status")}</th><th className="p-3 text-right">{t("total")}</th><th className="p-3" /></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.teacherId} className="border-t border-line/60" data-testid="payroll-row">
              <td className="p-3 font-semibold">{r.teacher}</td>
              <td className="p-3">{r.statement ? <Pill status={r.statement.status} label={t(`st.${r.statement.status}` as never)} /> : <span className="text-muted">{r.hasConfig ? t("notCalculated") : t("noConfig")}</span>}{r.statement?.negative && <span className="ml-2 inline-flex items-center gap-1 text-xs text-pink"><AlertTriangle className="h-3.5 w-3.5" />{t("negativeShort")}</span>}</td>
              <td className="whitespace-nowrap p-3 text-right font-semibold">{r.statement ? money(r.statement.total) : "–"}</td>
              <td className="p-3 text-right">{r.statement ? <Link href={`/admin/payroll/${r.statement.id}`} className="font-semibold text-primary" data-testid="open-statement">{t("open")}</Link> : <Link href={`/admin/teachers/${r.teacherId}`} className="text-sm text-muted underline">{t("setPay")}</Link>}</td></tr>))}</tbody></table></div>
      )}
      <section className="mt-6 space-y-2" aria-label={t("soon")}><h2 className="font-display text-lg font-semibold">{t("soon")}</h2>
        <ul className="grid gap-2 sm:grid-cols-2">{(["advances", "bankFile", "taxes", "profitability"] as const).map((k) => <li key={k} className="flex items-center justify-between gap-3 rounded-2xl border-2 border-dashed border-sun/60 bg-surface px-4 py-3 opacity-90"><span className="font-display font-semibold">{t(`soonItems.${k}` as never)}</span><ComingSoon /></li>)}</ul></section>
    </>
  );
}

/** The breakdown shared by the admin detail page, the teacher's own view and (in spirit) the payslip. */
export function Breakdown({ s }: { s: StatementView }) {
  const t = useTranslations("acc.pay"); const money = useMoney();
  const row = (k: string, v: string, id: string, sub?: string) => <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2"><dt><span className="font-semibold">{k}</span>{sub && <span className="block text-xs text-muted">{sub}</span>}</dt><dd className="whitespace-nowrap font-semibold" data-testid={id}>{v}</dd></div>;
  return (
    <div data-testid="statement-breakdown">
      <dl>
        {row(t("fixed"), money(s.fixedAmount), "st-fixed")}
        {row(t("percentAmount"), money(s.percentAmount), "st-percent", t("percentSub", { base: money(s.collectedBase), pct: formatBps(s.percentBps) }))}
        {row(t("lessonsAmount"), money(s.lessonsAmount), "st-lessons", t("lessonsSub", { n: s.lessonsCount, rate: money(s.perLessonRate) }))}
        {row(t("adjustments"), money(s.adjustmentsTotal), "st-adjustments")}
        <div className="flex items-baseline justify-between gap-3 pt-3"><dt className="font-display text-lg font-bold">{t("total")}</dt><dd className="font-display text-2xl font-bold" data-testid="st-total">{money(s.total)}</dd></div>
      </dl>
      {s.negative && <p className="mt-3 flex items-start gap-2 rounded-2xl bg-pink/10 p-3 text-sm text-pink" role="alert" data-testid="st-negative"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("negativeWarn", { raw: money(s.rawTotal) })}</p>}
      {s.lines.length > 0 && <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm" data-testid="st-groups"><thead className="text-muted"><tr><th className="py-1.5">{t("group")}</th><th className="py-1.5 text-right">{t("collected")}</th><th className="py-1.5 text-right">{t("lessons")}</th></tr></thead>
        <tbody>{s.lines.map((l) => <tr key={l.groupId} className="border-t border-line/60" data-testid="st-group-row"><td className="py-1.5 font-semibold">{l.name}</td><td className="py-1.5 text-right">{money(l.collected)}</td><td className="py-1.5 text-right">{l.lessons}</td></tr>)}</tbody></table></div>}
      {s.adjustments.length > 0 && <ul className="mt-4 space-y-1 text-sm" data-testid="st-adjustment-list">{s.adjustments.map((a) => <li key={a.id} className="flex justify-between gap-3"><span>{a.reason}</span><span className={a.amount < 0 ? "text-pink" : "text-[#0f7a4f]"}>{a.amount > 0 ? "+" : ""}{money(a.amount)}</span></li>)}</ul>}
    </div>
  );
}

export function StatementDetail({ s }: { s: StatementView }) {
  const t = useTranslations("acc.pay"); const ta = useTranslations("acc"); const e = useErr(); const money = useMoney(); const date = useDate(); const mname = useMonthName(); const router = useRouter();
  const [pending, start] = useTransition(); const locale = useLocale();
  const [adj, setAdj] = useState<{ sign: "+" | "-"; amount: number | null; reason: string } | null>(null), [adjErr, setAdjErr] = useState("");
  const [paying, setPaying] = useState<{ date: string; method: string; note: string } | null>(null), [payErr, setPayErr] = useState("");
  const [unapproving, setUn] = useState(false), [voiding, setVoid] = useState(false);
  const run = (fn: () => Promise<{ ok: boolean; code?: string }>, ok: string) => start(async () => { const r = await fn(); if (!r.ok) return void toast.error(e(r.code) ?? ""); toast.success(ok); router.refresh(); });
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tashkent" });
  return (
    <>
      <PageHeader title={s.teacher} subtitle={`${t("for", { month: mname(s.month, true) })}`} back={<Link href={`/admin/payroll?month=${s.month}`} className="text-sm font-semibold text-primary">← {t("title")}</Link>}
        actions={<><Pill status={s.status} label={t(`st.${s.status}` as never)} testid="statement-status" /><a href={`/${locale}/print/payslip/${s.id}`} target="_blank" rel="noreferrer" data-testid="payslip-link"><Button type="button" variant="ghost"><Printer className="h-4 w-4" />{t("payslip")}</Button></a></>} />
      <div className="grid gap-5 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="card min-w-0 p-5"><Breakdown s={s} /></div>
        <div className="space-y-3">
          {s.status === "DRAFT" && (<div className="card space-y-3 p-5"><p className="text-sm text-muted">{t("draftNote")}</p>
            <Button type="button" variant="ghost" className="w-full" onClick={() => run(() => calculatePayrollAction(s.month), t("recalculated"))} disabled={pending} data-testid="recalculate"><Calculator className="h-4 w-4" />{t("recalculate")}</Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => { setAdjErr(""); setAdj({ sign: "+", amount: null, reason: "" }); }} data-testid="add-adjustment">{t("addAdjustment")}</Button>
            <Button type="button" className="w-full" onClick={() => run(() => approvePayrollAction(s.id), t("approved"))} disabled={pending} data-testid="approve-statement"><Check className="h-4 w-4" />{t("approve")}</Button></div>)}
          {s.status === "APPROVED" && (<div className="card space-y-3 p-5"><p className="text-sm text-muted">{t("approvedNote")}</p>
            <Button type="button" variant="sun" className="w-full" onClick={() => { setPayErr(""); setPaying({ date: today, method: "CASH", note: "" }); }} data-testid="mark-paid"><Wallet className="h-4 w-4" />{t("markPaid")}</Button>
            <Button type="button" variant="ghost" className="w-full" onClick={() => setUn(true)} data-testid="unapprove"><Undo2 className="h-4 w-4" />{t("unapprove")}</Button></div>)}
          {s.status === "PAID" && (<div className="card space-y-3 p-5" data-testid="paid-box"><p className="font-display font-semibold">{t("paidOn")}: {s.payoutDate ? date(s.payoutDate) : "–"}</p><p className="text-sm text-muted">{s.payoutMethod ? ta(`method.${s.payoutMethod}` as never) : ""}{s.payoutNote ? ` · ${s.payoutNote}` : ""}</p>
            {s.expenseId && <Link href="/admin/expenses" className="block text-sm font-semibold text-primary" data-testid="expense-link">{t("expenseCreated")}</Link>}
            <Button type="button" variant="pink" className="w-full" onClick={() => setVoid(true)} data-testid="void-payout"><Undo2 className="h-4 w-4" />{t("voidPayout")}</Button></div>)}
          {s.status === "DRAFT" && s.adjustments.length > 0 && <div className="card p-4"><p className="mb-2 font-display text-sm font-semibold">{t("removeAdjustment")}</p><ul className="space-y-1">{s.adjustments.map((a) => <li key={a.id} className="flex items-center justify-between gap-2 text-sm"><span className="truncate">{a.reason}</span><button type="button" aria-label={t("removeAdjustment")} onClick={() => run(() => removeAdjustmentAction(a.id), t("adjustmentRemoved"))} className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-pink hover:bg-pink/10" data-testid="remove-adjustment"><Trash2 className="h-4 w-4" /></button></li>)}</ul></div>}
        </div>
      </div>
      <Modal open={!!adj} onClose={() => !pending && setAdj(null)} title={t("addAdjustment")}>
        {adj && <form noValidate className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await addAdjustmentAction(s.id, (adj.sign === "-" ? -1 : 1) * (adj.amount ?? 0), adj.reason); if (!r.ok) return void setAdjErr(r.code); toast.success(t("adjustmentAdded")); setAdj(null); router.refresh(); }); }}>
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <Field label={t("kind")} htmlFor="a-sign"><SelectInput id="a-sign" value={adj.sign} onChange={(x) => setAdj({ ...adj, sign: x.target.value as "+" | "-" })} data-testid="a-sign"><option value="+">{t("bonus")}</option><option value="-">{t("deduction")}</option></SelectInput></Field>
            <Field label={t("amount")} htmlFor="a-amount"><MoneyInput id="a-amount" value={adj.amount} onChange={(n) => setAdj({ ...adj, amount: n })} data-testid="a-amount" /></Field></div>
          <Field label={t("reason")} htmlFor="a-reason" error={adjErr ? e(adjErr) : undefined}><TextInput id="a-reason" value={adj.reason} maxLength={200} onChange={(x) => setAdj({ ...adj, reason: x.target.value })} invalid={!!adjErr} data-testid="a-reason" /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setAdj(null)}>{ta("cancel")}</Button><Button type="submit" disabled={pending} data-testid="a-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{ta("save")}</Button></div></form>}
      </Modal>
      <Modal open={!!paying} onClose={() => !pending && setPaying(null)} title={t("markPaid")}>
        {paying && <form noValidate className="space-y-4" onSubmit={(ev) => { ev.preventDefault(); start(async () => { const r = await markPaidAction(s.id, paying); if (!r.ok) return void setPayErr(r.code); toast.success(t("paid")); setPaying(null); router.refresh(); }); }}>
          <p className="rounded-2xl bg-surface-2 p-3 text-sm">{t("payConfirm", { amount: money(s.total) })}</p>
          <div className="grid gap-4 sm:grid-cols-2"><Field label={t("payDate")} htmlFor="p-date"><TextInput id="p-date" type="date" max={today} value={paying.date} onChange={(x) => setPaying({ ...paying, date: x.target.value })} data-testid="p-date" /></Field>
            <Field label={ta("exp.method")} htmlFor="p-method"><MethodSelect id="p-method" value={paying.method} onChange={(m) => setPaying({ ...paying, method: m })} /></Field></div>
          <Field label={ta("exp.note")} htmlFor="p-note" optional><TextInput id="p-note" value={paying.note} maxLength={300} onChange={(x) => setPaying({ ...paying, note: x.target.value })} data-testid="p-note" /></Field>
          {payErr && <p className="text-sm text-pink" role="alert">{e(payErr)}</p>}
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setPaying(null)}>{ta("cancel")}</Button><Button type="submit" variant="sun" disabled={pending} data-testid="p-save">{pending && <Loader2 className="h-4 w-4 animate-spin" />}{t("markPaid")}</Button></div></form>}
      </Modal>
      <ReasonDialog open={unapproving} onClose={() => setUn(false)} title={t("unapproveTitle")} text={t("unapproveText")} confirmLabel={t("unapprove")} testid="unapprove-reason"
        onSubmit={async (reason) => { const r = await unapprovePayrollAction(s.id, reason); if (!r.ok) return r.code; toast.success(t("unapproved")); setUn(false); router.refresh(); return null; }} />
      <ReasonDialog open={voiding} onClose={() => setVoid(false)} title={t("voidPayoutTitle")} text={t("voidPayoutText")} confirmLabel={t("voidPayout")} testid="void-payout-reason"
        onSubmit={async (reason) => { const r = await voidPayoutAction(s.id, reason); if (!r.ok) return r.code; toast.success(t("payoutVoided")); setVoid(false); router.refresh(); return null; }} />
    </>
  );
}

/** A teacher's own payroll: only APPROVED / PAID statements, never drafts. Read only. */
export function MyPayrollView({ statements }: { statements: StatementView[] }) {
  const t = useTranslations("acc.pay"); const mname = useMonthName(); const date = useDate(); const locale = useLocale();
  return (
    <>
      <PageHeader title={t("mineTitle")} subtitle={t("mineSubtitle")} />
      {statements.length === 0 ? <EmptyState title={t("mineEmpty")} text={t("mineEmptyText")} /> : (
        <div className="space-y-4" data-testid="my-statements">{statements.map((s) => (
          <section key={s.id} className="card p-5" data-testid="my-statement" data-status={s.status}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="font-display text-xl font-bold">{mname(s.month)}</h2>
              <div className="flex items-center gap-2"><Pill status={s.status} label={t(`st.${s.status}` as never)} />{s.payoutDate && <span className="text-sm text-muted">{t("paidOn")}: {date(s.payoutDate)}</span>}
                <a href={`/${locale}/print/payslip/${s.id}`} target="_blank" rel="noreferrer" data-testid="my-payslip-link" className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10"><Printer className="h-4 w-4" />{t("payslip")}</a></div></div>
            <Breakdown s={s} /></section>))}</div>
      )}
    </>
  );
}
