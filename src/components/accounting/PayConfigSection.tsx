"use client";

import { Loader2, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addPayConfigAction } from "@/app/actions/payroll";
import { Section } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { formatBps } from "@/lib/payroll-core";
import { MoneyInput, useDate, useErr, useMoney } from "./bits";

interface Cfg { id: string; effectiveFrom: string; fixedAmount: number | null; percentBps: number | null; perLessonRate: number | null }
/** Pay rules of one teacher: effective-dated, never edited in place (a change is a new row, so old months keep their rules). Percent is typed as %, stored as basis points. */
export function PayConfigSection({ teacherId, configs, today }: { teacherId: string; configs: Cfg[]; today: string }) {
  const t = useTranslations("acc.cfg"); const e = useErr(); const money = useMoney(); const date = useDate(); const router = useRouter();
  const [v, setV] = useState({ effectiveFrom: today.slice(0, 8) + "01", fixedAmount: null as number | null, percent: "", perLessonRate: null as number | null }), [err, setErr] = useState(""), [pending, start] = useTransition();
  const submit = (ev: React.FormEvent) => { ev.preventDefault(); start(async () => { const r = await addPayConfigAction(teacherId, v); if (!r.ok) return void setErr(r.code); setErr(""); toast.success(t("saved")); setV({ ...v, fixedAmount: null, percent: "", perLessonRate: null }); router.refresh(); }); };
  return (
    <Section title={t("title")}>
      <p className="mb-4 text-sm text-muted">{t("hint")}</p>
      <form onSubmit={submit} noValidate className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="pay-config-form">
        <Field label={t("effectiveFrom")} htmlFor="c-from"><TextInput id="c-from" type="date" value={v.effectiveFrom} onChange={(x) => setV({ ...v, effectiveFrom: x.target.value })} data-testid="cfg-from" /></Field>
        <Field label={t("fixed")} htmlFor="c-fixed" optional><MoneyInput id="c-fixed" value={v.fixedAmount} onChange={(n) => setV({ ...v, fixedAmount: n })} data-testid="cfg-fixed" /></Field>
        <Field label={t("percent")} htmlFor="c-pct" optional hint={t("percentHint")}><TextInput id="c-pct" inputMode="decimal" value={v.percent} maxLength={6} onChange={(x) => setV({ ...v, percent: x.target.value.replace(/[^\d.,]/g, "") })} data-testid="cfg-percent" /></Field>
        <Field label={t("perLesson")} htmlFor="c-lesson" optional><MoneyInput id="c-lesson" value={v.perLessonRate} onChange={(n) => setV({ ...v, perLessonRate: n })} data-testid="cfg-lesson" /></Field>
        <div className="sm:col-span-2 lg:col-span-4">{err && <p className="mb-2 text-sm text-pink" role="alert" data-testid="cfg-error">{e(err)}</p>}<Button type="submit" disabled={pending} data-testid="cfg-save">{pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{t("add")}</Button></div>
      </form>
      {configs.length === 0 ? <p className="text-muted" data-testid="cfg-empty">{t("none")}</p> : (
        <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-left text-sm" data-testid="cfg-history"><thead className="text-muted"><tr><th className="py-1.5">{t("effectiveFrom")}</th><th className="py-1.5">{t("fixed")}</th><th className="py-1.5">{t("percent")}</th><th className="py-1.5">{t("perLesson")}</th></tr></thead>
          <tbody>{configs.map((c, i) => <tr key={c.id} className="border-t border-line/60" data-testid="cfg-row"><td className="py-1.5 font-semibold">{date(c.effectiveFrom)}{i === 0 && <span className="ml-2 text-xs text-primary">{t("latest")}</span>}</td><td>{c.fixedAmount === null ? "–" : money(c.fixedAmount)}</td><td>{c.percentBps === null ? "–" : formatBps(c.percentBps)}</td><td>{c.perLessonRate === null ? "–" : money(c.perLessonRate)}</td></tr>)}</tbody></table></div>
      )}
    </Section>
  );
}
