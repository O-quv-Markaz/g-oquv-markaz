"use client";

import { RateNote } from "@/components/attendance/RateNote";
import { ScrollFade } from "@/components/ui/ScrollFade";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { holidayNameOf } from "@/lib/holiday-core";
import { useState } from "react";
import { EmptyState } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ExportMenu } from "@/components/reports/ExportMenu";
import { Link, useRouter } from "@/i18n/navigation";
import type { CellState, Sheet, SheetCell } from "@/lib/attendance-types";
import { weekdayOfKey } from "@/lib/schedule";
import { weekdayName } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { CancelLessonDialog, OverrideDialog, RestoreLessonDialog, type LessonRef, type OverrideTarget } from "./dialogs";
import { monthTitle, shiftMonth } from "./StudentAttendanceView";

const cellTone: Record<CellState | "flagged", string> = {
  present: "bg-mint/70 text-deep", late: "bg-sun text-deep", absent: "bg-pink text-white", excused: "bg-primary/30 text-primary",
  cancelled: "bg-line text-muted", notyet: "bg-transparent text-muted ring-1 ring-dashed ring-line", na: "bg-transparent text-muted/40", flagged: "",
};
const glyph: Record<CellState, string> = { present: "✓", late: "L", absent: "✕", excused: "E", cancelled: "–", notyet: "", na: "·" };

export function AttendanceSheet({ sheet, baseHref, isAdmin }: { sheet: Sheet; baseHref: string; isAdmin: boolean }) {
  const t = useTranslations("att.sheet");
  const locale = useLocale();
  const router = useRouter();
  const [override, setOverride] = useState<OverrideTarget | null>(null);
  const [cancel, setCancel] = useState<LessonRef | null>(null);
  const [restore, setRestore] = useState<LessonRef | null>(null);
  const refresh = () => router.refresh();
  const ref = (l: Sheet["lessons"][number]): LessonRef => ({ groupId: sheet.groupId, scheduleId: l.scheduleId, lessonDate: l.dateKey, groupName: sheet.groupName, date: l.dateKey, time: l.startTime });

  const nav = (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <Link href={`${baseHref}&month=${shiftMonth(sheet.month, -1)}`} scroll={false} aria-label={t("prev")} data-testid="prev-month" className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 ring-1 ring-line hover:bg-primary/10"><ChevronLeft className="h-5 w-5" /></Link>
        <h2 className="min-w-44 text-center font-display text-xl font-bold" data-testid="month-title">{monthTitle(locale, sheet.month)}</h2>
        <Link href={`${baseHref}&month=${shiftMonth(sheet.month, 1)}`} scroll={false} aria-label={t("next")} data-testid="next-month" className="grid h-10 w-10 place-items-center rounded-xl bg-surface-2 ring-1 ring-line hover:bg-primary/10"><ChevronRight className="h-5 w-5" /></Link>
      </div>
      <ExportMenu kind="attendance" extra={{ group: sheet.groupId, month: sheet.month }} />
    </div>
  );
  if (sheet.lessons.length === 0) return <div className="card p-5">{nav}<EmptyState compact title={t("empty")} text={t("emptyText")} /></div>;

  return (
    <div className="card p-4 sm:p-6" data-testid="sheet">
      {nav}
      <ScrollFade axis="both" tone="bg" className="rounded-2xl ring-1 ring-line" innerClassName="max-h-[70vh]">
        <table className="border-separate border-spacing-0 text-center text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 top-0 z-30 min-w-44 bg-surface-2 px-3 py-2 text-left font-display text-muted">{t("student")}</th>
              {sheet.lessons.map((l) => (
                <th key={l.key} className={cn("sticky top-0 z-20 min-w-14 bg-surface-2 px-1 py-1.5 font-display", l.cancelled && "opacity-70")} data-testid="lesson-head" data-date={l.dateKey} data-cancelled={l.cancelled} data-holiday={holidayNameOf(l.cancelReason) ?? undefined} title={holidayNameOf(l.cancelReason) !== null ? t("holiday", { name: holidayNameOf(l.cancelReason) ?? "" }) : undefined}>
                  <div className="text-xs text-muted">{weekdayName(locale, weekdayOfKey(l.dateKey))}</div>
                  <div className="text-base">{Number(l.dateKey.slice(8))}</div>
                  <div className="text-[10px] font-medium text-muted">{l.startTime}</div>
                  {holidayNameOf(l.cancelReason) !== null && <div className="mx-auto max-w-14 truncate rounded bg-sun/30 px-0.5 text-[9px] font-bold text-[#8a6100]" data-testid="sheet-holiday">{t("holidayShort")}</div>}
                  <button type="button" aria-label={`${l.dateKey} ${l.startTime}`} data-testid="lesson-menu" onClick={() => (l.cancelled ? isAdmin && holidayNameOf(l.cancelReason) === null && setRestore(ref(l)) : setCancel(ref(l)))} className="mx-auto mt-0.5 grid h-5 w-5 place-items-center rounded text-muted hover:bg-primary/10 hover:text-primary"><MoreHorizontal className="h-3.5 w-3.5" /></button>
                </th>
              ))}
              <th className="sticky right-0 top-0 z-30 min-w-14 bg-surface-2 px-2 py-2 font-display text-muted">{t("percent")}</th>
            </tr>
          </thead>
          <tbody>
            {sheet.students.length === 0 && <tr><td colSpan={sheet.lessons.length + 2} className="px-4 py-6 text-muted">{t("noStudents")}</td></tr>}
            {sheet.students.map((s) => (
              <tr key={s.id} data-testid="sheet-row" data-name={s.name}>
                <td className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-left"><Link href={`/admin/students/${s.id}?tab=attendance`} className="flex items-center gap-2 font-display font-semibold hover:text-primary"><UserAvatar name={s.name} url={s.avatarUrl} size={28} /><span className="max-w-36 truncate">{s.name}</span></Link></td>
                {sheet.lessons.map((l) => {
                  const c: SheetCell = s.cells[l.key]!;
                  const clickable = c.state !== "cancelled" && c.state !== "na";
                  return (
                    <td key={l.key} className="p-1">
                      <button type="button" disabled={!clickable} data-testid="cell" data-student={s.name} data-date={l.dateKey} data-state={c.state} data-flagged={c.flagged}
                        title={`${t(`states.${c.state}` as never)}${c.lateMinutes ? ` · ${c.lateMinutes}` : ""}${c.note ? ` · ${c.note}` : ""}`}
                        onClick={() => setOverride({ groupId: sheet.groupId, scheduleId: l.scheduleId, lessonDate: l.dateKey, groupName: sheet.groupName, date: l.dateKey, time: l.startTime, studentId: s.id, studentName: s.name, current: c.status })}
                        className={cn("relative mx-auto grid h-9 w-9 place-items-center rounded-xl font-display font-bold transition-transform enabled:hover:scale-110", cellTone[c.state], c.flagged && "ring-2 ring-coral")}>
                        {glyph[c.state]}
                        {c.flagged && <span className="absolute -right-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-coral text-[10px] font-bold text-white">!</span>}
                        {c.noCheckOut && c.state === "present" && <span className="absolute -bottom-1 -right-1 h-2.5 w-2.5 rounded-full bg-coral" />}
                      </button>
                    </td>
                  );
                })}
                <td className="sticky right-0 z-10 bg-surface px-2 font-display font-bold" data-testid="student-percent">{s.percent === null ? "—" : `${s.percent}%`}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="sticky bottom-0 left-0 z-30 bg-surface-2 px-3 py-2 text-left text-xs font-semibold text-muted">{t("lessonPercent")}</td>
              {sheet.lessons.map((l) => <td key={l.key} className="sticky bottom-0 z-20 bg-surface-2 px-1 py-2 text-xs font-bold" data-testid="lesson-percent">{l.cancelled ? "–" : l.percent === null ? "—" : `${l.percent}%`}</td>)}
              <td className="sticky bottom-0 right-0 z-30 bg-surface-2" />
            </tr>
          </tfoot>
        </table>
      </ScrollFade>
      <RateNote className="mt-3" />
      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs font-semibold text-muted">
        {(["present", "late", "absent", "excused", "cancelled", "notyet", "na"] as const).map((k) => <span key={k} className="flex items-center gap-1.5"><span className={cn("grid h-5 w-5 place-items-center rounded-md text-[10px]", cellTone[k])}>{glyph[k]}</span>{t(`states.${k}`)}</span>)}
        <span className="flex items-center gap-1.5"><span className="h-5 w-5 rounded-md ring-2 ring-coral" />{t("states.flagged")}</span>
      </div>
      <OverrideDialog target={override} onClose={() => setOverride(null)} onDone={refresh} />
      <CancelLessonDialog lesson={cancel} onClose={() => setCancel(null)} onDone={refresh} />
      <RestoreLessonDialog lesson={restore} onClose={() => setRestore(null)} onDone={refresh} />
    </div>
  );
}
