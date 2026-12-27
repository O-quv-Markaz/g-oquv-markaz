"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveNotifySettingsAction } from "@/app/actions/telegram";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import type { NotifySettings } from "@/lib/notify-settings";

function Check({ label, checked, onChange, id }: { label: string; checked: boolean; onChange: (v: boolean) => void; id: string }) {
  return <label className="flex cursor-pointer items-center gap-2.5 font-semibold"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" data-testid={id} />{label}</label>;
}
function Num({ label, value, onChange, id, min, max }: { label: string; value: number; onChange: (v: number) => void; id: string; min: number; max: number }) {
  return <Field label={label} htmlFor={id}><TextInput id={id} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid={id} /></Field>;
}
function Group({ title, children }: { title: string; children: React.ReactNode }) { return <section className="card space-y-4 p-5 sm:p-6"><h2 className="text-xl font-semibold">{title}</h2>{children}</section>; }

export function NotifySettingsForm({ initial, bot }: { initial: NotifySettings; bot: { simulated: boolean; username: string } }) {
  const t = useTranslations("tg.settings"); const router = useRouter();
  const [v, setV] = useState(initial), [err, setErr] = useState(""), [pending, start] = useTransition();
  const set = <K extends keyof NotifySettings>(k: K, val: NotifySettings[K]) => setV((s) => ({ ...s, [k]: val }));
  const submit = (e: React.FormEvent) => { e.preventDefault(); start(async () => { const r = await saveNotifySettingsAction(v); if (!r.ok) return void setErr(r.code); setErr(""); toast.success(t("saved")); router.refresh(); }); };
  return (
    <form onSubmit={submit} noValidate className="space-y-5" data-testid="notify-settings-form">
      <p className="rounded-2xl bg-surface-2 p-3 text-sm" data-testid="bot-status">{bot.simulated ? t("botSim") : t("botReal", { name: bot.username })}</p>
      <Group title={t("verification")}>
        <Field label={t("phoneVerification")} htmlFor="n-pv" hint={t("phoneVerificationHint")}><SelectInput id="n-pv" value={v.phoneVerification} onChange={(e) => set("phoneVerification", e.target.value as NotifySettings["phoneVerification"])} data-testid="n-pv"><option value="OFF">{t("pv.OFF")}</option><option value="OPTIONAL">{t("pv.OPTIONAL")}</option><option value="REQUIRED">{t("pv.REQUIRED")}</option></SelectInput></Field>
      </Group>
      <Group title={t("quiet")}>
        <Check id="n-quiet" label={t("quietOn")} checked={v.quietEnabled} onChange={(x) => set("quietEnabled", x)} />
        <div className="grid gap-4 sm:grid-cols-2"><Field label={t("quietStart")} htmlFor="n-qs"><TextInput id="n-qs" type="time" value={v.quietStart} onChange={(e) => set("quietStart", e.target.value)} data-testid="n-qs" /></Field><Field label={t("quietEnd")} htmlFor="n-qe"><TextInput id="n-qe" type="time" value={v.quietEnd} onChange={(e) => set("quietEnd", e.target.value)} data-testid="n-qe" /></Field></div>
        <p className="text-sm text-muted">{t("quietHint")}</p>
      </Group>
      <Group title={t("absence")}>
        <Check id="n-abs" label={t("enabled")} checked={v.absenceEnabled} onChange={(x) => set("absenceEnabled", x)} />
        <Check id="n-abs-g" label={t("toGuardian")} checked={v.absenceToGuardian} onChange={(x) => set("absenceToGuardian", x)} />
        <Check id="n-abs-s" label={t("toStudent")} checked={v.absenceToStudent} onChange={(x) => set("absenceToStudent", x)} />
        <p className="text-sm text-muted">{t("absenceHint")}</p>
      </Group>
      <Group title={t("low")}>
        <Check id="n-low" label={t("enabled")} checked={v.lowEnabled} onChange={(x) => set("lowEnabled", x)} />
        <div className="grid gap-4 sm:grid-cols-3"><Num id="n-low-rate" label={t("lowRate")} value={v.lowRate} min={1} max={100} onChange={(x) => set("lowRate", x)} /><Num id="n-low-days" label={t("lowDays")} value={v.lowDays} min={7} max={180} onChange={(x) => set("lowDays", x)} /><Num id="n-low-run" label={t("lowRun")} value={v.lowRun} min={0} max={20} onChange={(x) => set("lowRun", x)} /></div>
        <div className="flex flex-wrap gap-x-6 gap-y-2"><Check id="n-low-t" label={t("toTeacher")} checked={v.lowToTeacher} onChange={(x) => set("lowToTeacher", x)} /><Check id="n-low-a" label={t("toAdmin")} checked={v.lowToAdmin} onChange={(x) => set("lowToAdmin", x)} /><Check id="n-low-g" label={t("toGuardian")} checked={v.lowToGuardian} onChange={(x) => set("lowToGuardian", x)} /></div>
        <p className="text-sm text-muted">{t("lowHint")}</p>
      </Group>
      <Group title={t("pay")}>
        <Check id="n-due" label={t("dueOn")} checked={v.dueEnabled} onChange={(x) => set("dueEnabled", x)} />
        <Num id="n-due-days" label={t("dueDays")} value={v.dueDays} min={0} max={30} onChange={(x) => set("dueDays", x)} />
        <Check id="n-over" label={t("overdueOn")} checked={v.overdueEnabled} onChange={(x) => set("overdueEnabled", x)} />
        <div className="grid gap-4 sm:grid-cols-2"><Num id="n-over-every" label={t("overdueEvery")} value={v.overdueEvery} min={1} max={30} onChange={(x) => set("overdueEvery", x)} /><Num id="n-over-max" label={t("overdueMax")} value={v.overdueMax} min={1} max={10} onChange={(x) => set("overdueMax", x)} /></div>
        <Check id="n-pay-g" label={t("toGuardian")} checked={v.payToGuardian} onChange={(x) => set("payToGuardian", x)} />
      </Group>
      <Group title={t("parents")}>
        <Check id="n-par-on" label={t("parentNotices")} checked={v.parentNotices} onChange={(x) => set("parentNotices", x)} />
        <Check id="n-par-phone" label={t("teacherSeesParentPhone")} checked={v.teacherSeesParentPhone} onChange={(x) => set("teacherSeesParentPhone", x)} />
        <Check id="n-rem-on" label={t("reminderOn")} checked={v.lessonReminderEnabled} onChange={(x) => set("lessonReminderEnabled", x)} />
        <Num id="n-rem-min" label={t("reminderMinutes")} value={v.lessonReminderMinutes} min={15} max={720} onChange={(x) => set("lessonReminderMinutes", x)} />
        <Check id="n-week-on" label={t("weeklyOn")} checked={v.weeklyEnabled} onChange={(x) => set("weeklyEnabled", x)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("weeklyDay")} htmlFor="n-week-day"><SelectInput id="n-week-day" value={v.weeklyDay} onChange={(e) => set("weeklyDay", Number(e.target.value))} data-testid="n-week-day">{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{t(`day${d}` as never)}</option>)}</SelectInput></Field>
          <Field label={t("weeklyTime")} htmlFor="n-week-time"><TextInput id="n-week-time" type="time" value={v.weeklyTime} onChange={(e) => set("weeklyTime", e.target.value)} data-testid="n-week-time" /></Field>
        </div>
        <p className="text-sm text-muted">{t("parentsHint")}</p>
      </Group>
      {err && <p className="text-sm text-pink" role="alert" data-testid="n-error">{t("invalid")}</p>}
      <div className="flex justify-end"><Button type="submit" disabled={pending} data-testid="n-save">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button></div>
    </form>
  );
}
