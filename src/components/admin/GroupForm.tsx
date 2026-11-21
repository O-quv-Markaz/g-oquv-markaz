"use client";

import { scrollMainToTop } from "@/lib/scroll";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Loader2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { checkGroupConflictsAction, saveGroupAction, type ConflictView } from "@/app/actions/admin/groups";
import { Field, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { capacityState } from "@/lib/capacity";
import { formatUzs, parseUzs } from "@/lib/format";
import { attendanceWindowPreview, DEFAULT_WINDOWS, localDateKey, timeToMinutes, WEEK_ORDER } from "@/lib/schedule";
import { LEVELS, groupSchema } from "@/lib/validation-admin";
import { fieldErrors } from "@/lib/validation";
import { weekdayName } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { levelColor } from "./common";

export interface Slot { weekday: number; startTime: string; endTime: string }
export interface GroupFormValues {
  name: string; level: string; description: string; teacherId: string; room: string; capacity: number; monthlyFee: number;
  startDate: string; endDate: string; status: "PLANNED" | "ACTIVE";
  checkInOpensMinutesBefore: number; checkInClosesMinutesAfter: number; checkOutOpensMinutesBefore: number; checkOutClosesMinutesAfter: number;
  checkOutPolicy: "REQUIRED" | "FLAG_ONLY";
  schedule: Slot[];
}
export interface TeacherOption { id: string; fullName: string }

export function GroupForm({
  groupId, initial, teachers, role, selfName, activeCount = 0,
}: { groupId?: string; initial: GroupFormValues; teachers: TeacherOption[]; role: "ADMIN" | "TEACHER"; selfName: string; activeCount?: number }) {
  const t = useTranslations("admin.groupForm");
  const tv = useTranslations("validation");
  const err = useErrorText();
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState<GroupFormValues>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [conflicts, setConflicts] = useState<ConflictView[]>([]);
  const [checking, setChecking] = useState(false);
  const [force, setForce] = useState(false);
  const isAdmin = role === "ADMIN";
  const set = <K extends keyof GroupFormValues>(k: K, val: GroupFormValues[K]) => setV((s) => ({ ...s, [k]: val }));

  /* live conflict check (debounced); the server repeats it on save */
  const seq = useRef(0);
  const validSlots = useMemo(() => v.schedule.filter((s) => s.startTime && s.endTime && s.endTime > s.startTime), [v.schedule]);
  useEffect(() => {
    if (!validSlots.length) { setConflicts([]); return; }
    const mine = ++seq.current;
    setChecking(true);
    const id = setTimeout(async () => {
      const res = await checkGroupConflictsAction({ groupId, teacherId: isAdmin ? v.teacherId : undefined, room: v.room, schedule: validSlots }).catch(() => []);
      if (mine === seq.current) { setConflicts(res); setChecking(false); if (!res.length) setForce(false); }
    }, 400);
    return () => clearTimeout(id);
  }, [validSlots, v.teacherId, v.room, groupId, isAdmin]);

  /* schedule builder */
  const toggleDay = (d: number) => {
    const has = v.schedule.some((s) => s.weekday === d);
    if (has) return set("schedule", v.schedule.filter((s) => s.weekday !== d));
    const last = v.schedule[v.schedule.length - 1];
    set("schedule", [...v.schedule, { weekday: d, startTime: last?.startTime ?? "10:00", endTime: last?.endTime ?? "11:30" }]);
  };
  const addSlot = (d: number) => {
    const last = [...v.schedule].reverse().find((s) => s.weekday === d);
    const start = last ? Math.min(timeToMinutes(last.endTime) + 60, 22 * 60) : 10 * 60;
    const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
    set("schedule", [...v.schedule, { weekday: d, startTime: fmt(start), endTime: fmt(Math.min(start + 90, 23 * 60 + 59)) }]);
  };
  const updateSlot = (i: number, patch: Partial<Slot>) => set("schedule", v.schedule.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const removeSlot = (i: number) => set("schedule", v.schedule.filter((_, j) => j !== i));

  const first = validSlots[0];
  const preview = first ? attendanceWindowPreview(first.startTime, first.endTime, v) : null;
  const cap = capacityState(activeCount, v.capacity);
  const hard = conflicts.some((c) => c.type === "self");
  const soft = conflicts.filter((c) => c.type !== "self");
  const blocked = hard || (soft.length > 0 && (!isAdmin || !force));

  const conflictText = (c: ConflictView) => {
    const base = { day: weekdayName(locale, c.weekday), from: c.from, to: c.to, group: c.otherGroup ?? "" };
    if (c.type === "self") return t("conflictSelf", base);
    if (c.type === "teacher") return t(c.otherGroup ? "conflictTeacher" : "conflictTeacherHidden", base);
    return t(c.otherGroup ? "conflictRoom" : "conflictRoomHidden", base);
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = { ...v, teacherId: isAdmin ? v.teacherId : "" };
    const parsed = groupSchema.safeParse(payload);
    if (!parsed.success) { setErrors(fieldErrors(parsed.error)); scrollMainToTop(); return; }
    if (isAdmin && !v.teacherId) return setErrors({ teacherId: "teacherRequired" });
    setErrors({});
    start(async () => {
      const res = await saveGroupAction(groupId ?? null, payload, force);
      if (!res.ok) {
        if (res.conflicts) setConflicts(res.conflicts);
        setErrors(res.errors);
        if (res.errors.form && res.errors.form !== "conflicts") toast.error(err(res.errors.form));
        return;
      }
      toast.success(t(groupId ? "saved" : "created"));
      router.push(`/admin/groups/${res.id}`);
      router.refresh();
    });
  }

  const sections = [
    <section key="basics" className="card space-y-4 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">{t("basics")}</h2>
      <Field label={t("name")} error={err(errors.name)} htmlFor="g-name"><TextInput id="g-name" value={v.name} placeholder={t("namePlaceholder")} onChange={(e) => set("name", e.target.value)} invalid={!!errors.name} /></Field>
      <Field label={t("level")} error={err(errors.level)}>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("level")}>
          {LEVELS.map((l) => {
            const c = levelColor[l]!;
            return <button key={l} type="button" role="radio" aria-checked={v.level === l} onClick={() => set("level", l)} className={cn("min-w-14 rounded-2xl px-4 py-2.5 font-display text-lg font-bold ring-1 ring-line transition-all", v.level === l ? "text-white shadow-clay ring-0" : cn(c.bg, c.text))} style={v.level === l ? { background: c.bar } : undefined}>{l}</button>;
          })}
        </div>
      </Field>
      <Field label={t("description")} optional error={err(errors.description)} htmlFor="g-desc">
        <textarea id="g-desc" rows={2} maxLength={300} value={v.description} onChange={(e) => set("description", e.target.value)} className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        {isAdmin ? (
          <Field label={t("teacher")} error={err(errors.teacherId)} htmlFor="g-teacher">
            <SelectInput id="g-teacher" value={v.teacherId} onChange={(e) => set("teacherId", e.target.value)}>
              <option value="">{t("chooseTeacher")}</option>
              {teachers.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
            </SelectInput>
          </Field>
        ) : (
          <Field label={t("teacher")}><p className="rounded-2xl bg-surface-2 px-4 py-3.5 font-semibold ring-1 ring-line">{selfName}</p><p className="mt-1.5 text-sm text-muted">{t("teacherSelf")}</p></Field>
        )}
        <Field label={t("room")} optional error={err(errors.room)} htmlFor="g-room"><TextInput id="g-room" value={v.room} placeholder={t("roomPlaceholder")} onChange={(e) => set("room", e.target.value)} invalid={!!errors.room} /></Field>
        <Field label={t("capacity")} error={err(errors.capacity)} htmlFor="g-cap"><TextInput id="g-cap" type="number" inputMode="numeric" min={1} max={60} value={v.capacity || ""} onChange={(e) => set("capacity", Number(e.target.value))} invalid={!!errors.capacity} /></Field>
        <Field label={t("fee")} error={err(errors.monthlyFee)} htmlFor="g-fee"><TextInput id="g-fee" inputMode="numeric" value={v.monthlyFee ? formatUzs(v.monthlyFee) : ""} onChange={(e) => set("monthlyFee", parseUzs(e.target.value))} invalid={!!errors.monthlyFee} /></Field>
        <Field label={t("start")} error={err(errors.startDate)} htmlFor="g-start"><TextInput id="g-start" type="date" value={v.startDate} onChange={(e) => set("startDate", e.target.value)} invalid={!!errors.startDate} /></Field>
        <Field label={t("end")} optional error={err(errors.endDate)} hint={t("endHelp")} htmlFor="g-end"><TextInput id="g-end" type="date" value={v.endDate} onChange={(e) => set("endDate", e.target.value)} invalid={!!errors.endDate} /></Field>
        <Field label={t("statusLabel")} htmlFor="g-status">
          <SelectInput id="g-status" value={v.status} onChange={(e) => set("status", e.target.value as "PLANNED" | "ACTIVE")}><option value="ACTIVE">{t("statusActive")}</option><option value="PLANNED">{t("statusPlanned")}</option></SelectInput>
        </Field>
      </div>
      {groupId && cap.over && <p className="flex items-start gap-2 rounded-2xl bg-sun/25 px-4 py-3 text-sm font-semibold"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{t("capacityWarn", { count: activeCount, capacity: v.capacity })}</p>}
    </section>,

    <section key="schedule" className="card space-y-4 p-5 sm:p-6">
      <div><h2 className="text-xl font-semibold">{t("scheduleTitle")}</h2><p className="text-sm text-muted">{t("scheduleHelp")}</p></div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("addDay")}>
        {WEEK_ORDER.map((d) => {
          const on = v.schedule.some((s) => s.weekday === d);
          return <button key={d} type="button" aria-pressed={on} data-testid={`day-${d}`} onClick={() => toggleDay(d)} className={cn("min-w-14 rounded-2xl px-3 py-2.5 font-display font-semibold ring-1 ring-line transition-all active:scale-95", on ? "bg-primary text-white shadow-clay ring-0" : "bg-surface-2")}>{weekdayName(locale, d)}</button>;
        })}
      </div>
      {errors.schedule && <p role="alert" className="text-sm font-semibold text-pink">{err(errors.schedule)}</p>}
      <div className="space-y-3">
        {WEEK_ORDER.filter((d) => v.schedule.some((s) => s.weekday === d)).map((d) => (
          <motion.div key={d} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-surface-2 p-3 ring-1 ring-line">
            <div className="mb-2 flex items-center justify-between"><p className="font-display font-semibold">{weekdayName(locale, d, "long")}</p>
              <button type="button" onClick={() => addSlot(d)} className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-sm font-semibold text-primary hover:bg-primary/10"><Plus className="h-4 w-4" />{t("addSlot")}</button></div>
            {v.schedule.map((s, i) => s.weekday !== d ? null : (
              <div key={i} className="mb-2 last:mb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm font-semibold text-muted">{t("from")}<input aria-label={`${t("from")} ${i}`} data-testid={`start-${i}`} type="time" value={s.startTime} onChange={(e) => updateSlot(i, { startTime: e.target.value })} className="rounded-xl bg-surface px-3 py-2 text-base text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary" /></label>
                  <label className="flex items-center gap-2 text-sm font-semibold text-muted">{t("to")}<input aria-label={`${t("to")} ${i}`} data-testid={`end-${i}`} type="time" value={s.endTime} onChange={(e) => updateSlot(i, { endTime: e.target.value })} className="rounded-xl bg-surface px-3 py-2 text-base text-ink outline-none ring-1 ring-line focus:ring-2 focus:ring-primary" /></label>
                  <button type="button" onClick={() => removeSlot(i)} aria-label={t("removeSlot")} className="ml-auto grid h-9 w-9 place-items-center rounded-xl text-muted hover:bg-pink/10 hover:text-pink"><Trash2 className="h-4 w-4" /></button>
                </div>
                {(errors[`schedule.${i}.endTime`] || errors[`schedule.${i}.startTime`]) && <p role="alert" className="mt-1 text-sm font-semibold text-pink">{err(errors[`schedule.${i}.endTime`] ?? errors[`schedule.${i}.startTime`])}</p>}
              </div>
            ))}
          </motion.div>
        ))}
      </div>
    </section>,

    <section key="windows" className="card space-y-4 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><h2 className="text-xl font-semibold">{t("windowsTitle")}</h2><p className="text-sm text-muted">{t("windowsHelp")}</p></div>
        <button type="button" onClick={() => setV((s) => ({ ...s, ...DEFAULT_WINDOWS, checkOutPolicy: "REQUIRED" }))} className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/10"><RotateCcw className="h-4 w-4" />{t("reset")}</button></div>
      <div className="grid gap-4 sm:grid-cols-2">
        {([["checkInOpensMinutesBefore", "inOpens"], ["checkInClosesMinutesAfter", "inCloses"], ["checkOutOpensMinutesBefore", "outOpens"], ["checkOutClosesMinutesAfter", "outCloses"]] as const).map(([k, label]) => (
          <Field key={k} label={t(label)} error={err(errors[k])} htmlFor={`g-${k}`}><TextInput id={`g-${k}`} type="number" inputMode="numeric" min={0} max={180} value={v[k]} onChange={(e) => set(k, Number(e.target.value))} invalid={!!errors[k]} /></Field>
        ))}
      </div>
      <Field label={t("policyTitle")} htmlFor="g-policy" hint={t(v.checkOutPolicy === "REQUIRED" ? "policyRequiredHelp" : "policyFlagHelp")}>
        <SelectInput id="g-policy" value={v.checkOutPolicy} onChange={(e) => set("checkOutPolicy", e.target.value as "REQUIRED" | "FLAG_ONLY")} data-testid="policy">
          <option value="REQUIRED">{t("policyRequired")}</option><option value="FLAG_ONLY">{t("policyFlag")}</option>
        </SelectInput>
      </Field>
      <p className="rounded-2xl bg-primary/10 px-4 py-3 text-sm font-semibold text-primary" data-testid="window-preview">
        {preview && first ? t("preview", { start: first.startTime, end: first.endTime, inOpens: preview.checkInOpens, inCloses: preview.checkInCloses, outOpens: preview.checkOutOpens, outCloses: preview.checkOutCloses }) : t("previewEmpty")}
      </p>
    </section>,
  ];

  return (
    <form method="post" onSubmit={submit} noValidate className="grid items-start gap-5 xl:grid-cols-[1fr_340px]">
      <div className="space-y-5">
        {sections.map((s, i) => <motion.div key={i} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.08, duration: 0.45 }}>{s}</motion.div>)}
      </div>
      <aside className="card space-y-4 p-5 xl:sticky xl:top-5">
        <h2 className="text-xl font-semibold">{t("conflictsTitle")}</h2>
        {checking && <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" />{t("checking")}</p>}
        {!checking && conflicts.length === 0 && <p className="flex items-center gap-2 text-sm font-semibold text-[#058a68] dark:text-mint" data-testid="no-conflicts"><CheckCircle2 className="h-5 w-5" />{t("conflictsOk")}</p>}
        {conflicts.length > 0 && (
          <ul className="space-y-2" data-testid="conflicts">
            {conflicts.map((c, i) => <li key={i} className="flex items-start gap-2 rounded-2xl bg-pink/10 px-3 py-2.5 text-sm font-semibold text-pink"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{conflictText(c)}</li>)}
          </ul>
        )}
        {soft.length > 0 && !hard && (isAdmin ? (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl bg-sun/25 px-3 py-3 text-sm font-semibold">
            <input type="checkbox" data-testid="override" checked={force} onChange={(e) => setForce(e.target.checked)} className="mt-0.5 h-5 w-5 accent-[rgb(var(--primary))]" />{t("overrideLabel")}
          </label>
        ) : <p className="text-sm text-muted">{t("teacherBlocked")}</p>)}
        {soft.length > 0 && isAdmin && <p className="text-xs text-muted">{t("overrideHint")}</p>}
        {errors.form === "conflicts" && !conflicts.length && <p role="alert" className="text-sm font-semibold text-pink">{tv("conflicts")}</p>}
        <div className="flex flex-col gap-2 pt-1">
          <Button type="submit" disabled={pending || blocked} data-testid="save-group">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{groupId ? t("save") : t("create")}</Button>
          <Link href={groupId ? `/admin/groups/${groupId}` : "/admin/groups"} className="rounded-2xl px-6 py-3 text-center font-display font-semibold text-muted hover:bg-surface-2">{t("cancel")}</Link>
        </div>
      </aside>
    </form>
  );
}
