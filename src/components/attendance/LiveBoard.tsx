"use client";

import { holidayNameOf } from "@/lib/holiday-core";
import { AlertTriangle, Check, DoorOpen, Pencil, QrCode, UserRound, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState } from "@/components/admin/common";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { Button } from "@/components/ui/Button";
import { Link } from "@/i18n/navigation";
import type { Phase } from "@/lib/attendance-core";
import { phaseFromIso } from "@/lib/attendance-client";
import type { Board, BoardLesson, BoardStudent } from "@/lib/attendance-types";
import { timeOfDay } from "@/lib/weekday";
import { formatDay } from "@/lib/weekday";
import { cn } from "@/lib/utils";
import { CancelLessonDialog, OverrideDialog, RejectScanDialog, RestoreLessonDialog, confirmScan, type LessonRef, type OverrideTarget } from "./dialogs";
import { useServerNow } from "./useServerNow";

const phaseTone: Record<Phase, string> = {
  upcoming: "bg-line text-muted", checkin_open: "bg-mint text-deep", in_progress: "bg-primary text-white",
  checkout_open: "bg-sun text-deep", finished: "bg-surface-2 text-muted ring-1 ring-line", cancelled: "bg-pink/15 text-pink line-through",
};

export function LiveBoard({ initial, isAdmin }: { initial: Board; isAdmin: boolean }) {
  const t = useTranslations("att");
  const [board, setBoard] = useState(initial);
  const [fetchedAt, setFetchedAt] = useState(initial.now);
  const now = useServerNow(fetchedAt);
  const [override, setOverride] = useState<OverrideTarget | null>(null);
  const [cancel, setCancel] = useState<LessonRef | null>(null);
  const [restore, setRestore] = useState<LessonRef | null>(null);
  const [reject, setReject] = useState<{ attendanceId: string; side: "in" | "out"; studentName: string } | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/attendance/live", { cache: "no-store" }).catch(() => null);
    if (res?.ok && alive.current) { const b = (await res.json()) as Board; setBoard(b); setFetchedAt(b.now); }
  }, []);
  useEffect(() => { alive.current = true; const id = setInterval(refresh, 5000); return () => { alive.current = false; clearInterval(id); }; }, [refresh]);

  if (board.lessons.length === 0) {
    return <EmptyState title={t("board.empty")} text={t("board.emptyText")} mood="happy" action={<Link href="/admin/attendance/qr"><Button type="button"><QrCode className="h-5 w-5" />{t("board.showQr")}</Button></Link>} />;
  }
  return (
    <div className="space-y-5" data-testid="board">
      <p className="text-sm text-muted" data-testid="board-updated">{t("board.updated", { time: timeOfDay(now) })}</p>
      {board.lessons.map((l) => (
        <LessonCard key={l.key} l={l} now={now} isAdmin={isAdmin}
          onOverride={(s) => setOverride({ groupId: l.groupId, scheduleId: l.scheduleId, lessonDate: l.dateKey, groupName: l.groupName, date: l.dateKey, time: l.startTime, studentId: s.id, studentName: s.name, current: s.status })}
          onCancel={() => setCancel({ groupId: l.groupId, scheduleId: l.scheduleId, lessonDate: l.dateKey, groupName: l.groupName, date: l.dateKey, time: l.startTime })}
          onRestore={() => setRestore({ groupId: l.groupId, scheduleId: l.scheduleId, lessonDate: l.dateKey, groupName: l.groupName, date: l.dateKey, time: l.startTime })}
          onReject={(s, side) => s.attendanceId && setReject({ attendanceId: s.attendanceId, side, studentName: s.name })}
          onConfirm={(s, side) => s.attendanceId && void confirmScan(s.attendanceId, side, refresh, t("dialog.confirmDone"))} />
      ))}
      <OverrideDialog target={override} onClose={() => setOverride(null)} onDone={refresh} />
      <CancelLessonDialog lesson={cancel} onClose={() => setCancel(null)} onDone={refresh} />
      <RestoreLessonDialog lesson={restore} onClose={() => setRestore(null)} onDone={refresh} />
      <RejectScanDialog target={reject} onClose={() => setReject(null)} onDone={refresh} />
    </div>
  );
}

function LessonCard({ l, now, isAdmin, onOverride, onCancel, onRestore, onReject, onConfirm }: {
  l: BoardLesson; now: Date; isAdmin: boolean; onOverride: (s: BoardStudent) => void; onCancel: () => void; onRestore: () => void;
  onReject: (s: BoardStudent, side: "in" | "out") => void; onConfirm: (s: BoardStudent, side: "in" | "out") => void;
}) {
  const t = useTranslations("att");
  const locale = useLocale();
  const phase = phaseFromIso(l, now);
  const checkedIn = l.students.filter((s) => s.checkInAt && s.status === "PRESENT").length;
  const w = l.windows;
  return (
    <section className={cn("card overflow-hidden p-5 sm:p-6", phase === "cancelled" && "opacity-80")} data-testid="board-lesson" data-phase={phase} data-group={l.groupName}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/admin/groups/${l.groupId}?tab=attendance`} className="font-display text-xl font-bold hover:text-primary">{l.groupName}</Link>
            <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-bold", phaseTone[phase])} data-testid="phase">{t(`phase.${phase}` as never)}</span>
          </div>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <span className="font-display font-semibold text-ink">{l.startTime}–{l.endTime}</span>
            {l.room && <span className="flex items-center gap-1"><DoorOpen className="h-4 w-4" />{l.room}</span>}
            {l.teacherName && <span className="flex items-center gap-1"><UserRound className="h-4 w-4" />{l.teacherName}</span>}
            <span>{formatDay(locale, `${l.dateKey}T05:00:00Z`)}</span>
          </p>
          <p className="mt-1 text-xs text-muted">{t("board.windows", { a: timeOfDay(w.checkInOpensAt), b: timeOfDay(w.checkInClosesAt), c: timeOfDay(w.checkOutOpensAt), d: timeOfDay(w.checkOutClosesAt) })}</p>
          {l.cancelled && <p className="mt-1 text-sm font-semibold text-pink" data-testid="cancel-note">{holidayNameOf(l.cancelReason) !== null ? t("board.holidayNote", { name: holidayNameOf(l.cancelReason) ?? "" }) : t("board.cancelledNote", { reason: l.cancelReason ?? "" })}</p>}
        </div>
        <div className="flex flex-col items-end gap-2">
          <p className="rounded-2xl bg-primary/10 px-3 py-1.5 font-display text-lg font-bold text-primary" data-testid="counter">{t("board.checkedIn", { n: checkedIn, total: l.students.length })}</p>
          {l.cancelled ? (isAdmin && <Button type="button" variant="ghost" onClick={onRestore} data-testid="restore-lesson">{t("board.restoreLesson")}</Button>) : (
            <Button type="button" variant="ghost" onClick={onCancel} data-testid="cancel-lesson">{t("board.cancelLesson")}</Button>
          )}
        </div>
      </div>

      {!l.cancelled && (
        <ul className="mt-4 grid gap-2 lg:grid-cols-2">
          {l.students.length === 0 && <li className="text-muted">{t("board.noStudents")}</li>}
          {l.students.map((s) => <StudentRow key={s.id} s={s} phase={phase} onOverride={() => onOverride(s)} onReject={onReject} onConfirm={onConfirm} />)}
        </ul>
      )}
    </section>
  );
}

function StudentRow({ s, phase, onOverride, onReject, onConfirm }: { s: BoardStudent; phase: Phase; onOverride: () => void; onReject: (s: BoardStudent, side: "in" | "out") => void; onConfirm: (s: BoardStudent, side: "in" | "out") => void }) {
  const t = useTranslations("att");
  const pending = s.locIn?.review === "PENDING" ? ("in" as const) : s.locOut?.review === "PENDING" ? ("out" as const) : null;
  const ev = pending === "in" ? s.locIn : pending === "out" ? s.locOut : null;
  const label = s.status === "PRESENT" ? t("st.PRESENT") : s.status === "ABSENT" ? t("st.ABSENT") : s.status === "EXCUSED" ? t("st.EXCUSED") : t("st.NONE");
  const tone = s.status === "PRESENT" ? "bg-mint/25 text-[#058a68] dark:text-mint" : s.status === "ABSENT" ? "bg-pink/15 text-pink" : s.status === "EXCUSED" ? "bg-primary/15 text-primary" : "bg-line text-muted";
  void phase;
  return (
    <li className={cn("rounded-2xl bg-surface-2 p-3 ring-1", pending ? "ring-coral" : "ring-line")} data-testid="board-student" data-name={s.name} data-status={s.status ?? "NONE"}>
      <div className="flex items-center gap-3">
        <UserAvatar name={s.name} url={s.avatarUrl} size={38} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-display font-semibold">{s.name}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
            {s.checkInAt && <span data-testid="in-time">{t("st.in", { time: timeOfDay(s.checkInAt) })}</span>}
            {s.lateMinutes > 0 && s.status === "PRESENT" && <span className="font-semibold text-coral" data-testid="late-min">{t("st.late", { n: s.lateMinutes })}</span>}
            {s.checkOutAt && <span data-testid="out-time">{t("st.out", { time: timeOfDay(s.checkOutAt) })}</span>}
            {s.noCheckOut && <span className="font-semibold text-coral">{t("st.noOut")}</span>}
            {s.source === "MANUAL" && <span>{t("st.teacher")}</span>}
          </p>
          {s.note && <p className="truncate text-xs italic text-muted" title={s.note}>“{s.note}”</p>}
        </div>
        <span className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", tone)} data-testid="status-chip">{label}</span>
        <button type="button" onClick={onOverride} aria-label={`${t("board.override")}: ${s.name}`} title={t("board.override")} data-testid="override-btn" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-muted hover:bg-primary/10 hover:text-primary"><Pencil className="h-4 w-4" /></button>
      </div>
      {pending && ev && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-coral/15 px-3 py-2" data-testid="flagged">
          <p className="flex min-w-0 flex-1 basis-48 items-start gap-1.5 text-sm font-semibold text-[#b24a22] dark:text-coral"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span className="min-w-0 break-words">{t("loc.flagged")}{ev.distance !== null ? ` · ${t("loc.distance", { n: ev.distance })}` : ` · ${t("loc.unavailable")}`}</span></p>
          <div className="flex gap-1.5">
            <button type="button" onClick={() => onConfirm(s, pending)} data-testid="confirm-loc" className="flex items-center gap-1 rounded-xl bg-mint px-3 py-1.5 text-sm font-bold text-deep"><Check className="h-4 w-4" />{t("loc.confirm")}</button>
            <button type="button" onClick={() => onReject(s, pending)} data-testid="reject-loc" className="flex items-center gap-1 rounded-xl bg-pink px-3 py-1.5 text-sm font-bold text-white"><X className="h-4 w-4" />{t("loc.reject")}</button>
          </div>
        </div>
      )}
    </li>
  );
}
