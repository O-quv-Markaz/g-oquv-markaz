"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { cancelLessonAction, overrideAttendanceAction, reviewLocationAction, uncancelLessonAction } from "@/app/actions/attendance";
import { ConfirmDialog } from "@/components/admin/common";
import { Field, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { cn } from "@/lib/utils";

export interface LessonRef { groupId: string; scheduleId: string; lessonDate: string; groupName: string; date: string; time: string }
export interface OverrideTarget extends LessonRef { studentId: string; studentName: string; current: string | null }

const area = "w-full resize-none rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none placeholder:text-muted/70 focus:ring-4 focus:ring-primary/30";

export function OverrideDialog({ target, onClose, onDone }: { target: OverrideTarget | null; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("att.dialog");
  const ts = useTranslations("att.st");
  const tc = useTranslations("common");
  const err = useErrorText();
  const [status, setStatus] = useState<"PRESENT" | "ABSENT" | "EXCUSED">("PRESENT");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (target) { setStatus((target.current as typeof status) === "ABSENT" ? "PRESENT" : "ABSENT"); setReason(""); setErrors({}); } }, [target]);

  async function save() {
    if (!target) return;
    setBusy(true);
    const res = await overrideAttendanceAction({ groupId: target.groupId, scheduleId: target.scheduleId, lessonDate: target.lessonDate, studentId: target.studentId, status, reason });
    setBusy(false);
    if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
    toast.success(t("saved")); onClose(); onDone();
  }
  return (
    <Modal open={!!target} onClose={() => !busy && onClose()} title={t("overrideTitle")}>
      {target && (
        <div className="space-y-4">
          <p className="text-muted">{t("forStudent", { name: target.studentName, group: target.groupName, date: target.date, time: target.time })}</p>
          <Field label={t("status")}>
            <div className="grid grid-cols-3 gap-2" role="radiogroup">
              {(["PRESENT", "ABSENT", "EXCUSED"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={status === s} data-testid={`status-${s}`} onClick={() => setStatus(s)}
                  className={cn("rounded-2xl px-3 py-3 font-display font-semibold ring-1 ring-line transition-colors", status === s ? (s === "PRESENT" ? "bg-mint text-deep" : s === "ABSENT" ? "bg-pink text-white" : "bg-primary text-white") + " shadow-clay ring-0" : "bg-surface-2")}>
                  {ts(s)}
                </button>
              ))}
            </div>
          </Field>
          <Field label={t("reason")} error={err(errors.reason)} htmlFor="ov-reason">
            <textarea id="ov-reason" rows={3} maxLength={200} value={reason} placeholder={t("reasonPlaceholder")} onChange={(e) => setReason(e.target.value)} className={area} data-testid="override-reason" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>{tc("cancel")}</Button>
            <Button type="button" onClick={save} disabled={busy} data-testid="override-save">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{t("save")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function CancelLessonDialog({ lesson, onClose, onDone }: { lesson: LessonRef | null; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("att.dialog");
  const tc = useTranslations("common");
  const err = useErrorText();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (lesson) { setReason(""); setErrors({}); } }, [lesson]);
  async function go() {
    if (!lesson) return;
    setBusy(true);
    const res = await cancelLessonAction({ groupId: lesson.groupId, scheduleId: lesson.scheduleId, lessonDate: lesson.lessonDate, reason });
    setBusy(false);
    if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
    toast.success(t("cancelled")); onClose(); onDone();
  }
  return (
    <Modal open={!!lesson} onClose={() => !busy && onClose()} title={t("cancelTitle")}>
      {lesson && (
        <div className="space-y-4">
          <p className="text-muted">{t("cancelText", { group: lesson.groupName, date: lesson.date, time: lesson.time })}</p>
          <Field label={t("reason")} error={err(errors.reason)} htmlFor="cl-reason">
            <textarea id="cl-reason" rows={2} maxLength={200} value={reason} placeholder={t("cancelReason")} onChange={(e) => setReason(e.target.value)} className={area} data-testid="cancel-reason" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>{tc("cancel")}</Button>
            <Button variant="pink" type="button" onClick={go} disabled={busy} data-testid="cancel-confirm">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{t("cancelConfirm")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function RestoreLessonDialog({ lesson, onClose, onDone }: { lesson: LessonRef | null; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("att.dialog");
  const tb = useTranslations("att.board");
  const tg = useTranslations("auth.errors");
  return (
    <ConfirmDialog
      open={!!lesson} onClose={onClose} title={t("restoreTitle")} text={t("restoreText")} confirmLabel={tb("restoreLesson")}
      onConfirm={async () => { const r = await uncancelLessonAction({ groupId: lesson!.groupId, scheduleId: lesson!.scheduleId, lessonDate: lesson!.lessonDate }); onClose(); if (r.ok) { toast.success(t("restored")); onDone(); } else toast.error(tg("generic")); }}
    />
  );
}

export function RejectScanDialog({ target, onClose, onDone }: { target: { attendanceId: string; side: "in" | "out"; studentName: string } | null; onClose: () => void; onDone: () => void }) {
  const t = useTranslations("att.dialog");
  const tc = useTranslations("common");
  const err = useErrorText();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => { if (target) { setReason(""); setErrors({}); } }, [target]);
  async function go() {
    if (!target) return;
    setBusy(true);
    const res = await reviewLocationAction({ attendanceId: target.attendanceId, side: target.side, decision: "REJECTED", reason });
    setBusy(false);
    if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
    toast.success(t("rejectDone")); onClose(); onDone();
  }
  return (
    <Modal open={!!target} onClose={() => !busy && onClose()} title={t("rejectTitle")}>
      {target && (
        <div className="space-y-4">
          <p className="text-muted">{t("rejectText", { name: target.studentName })}</p>
          <Field label={t("reason")} error={err(errors.reason)} htmlFor="rj-reason">
            <textarea id="rj-reason" rows={2} maxLength={200} value={reason} placeholder={t("reasonPlaceholder")} onChange={(e) => setReason(e.target.value)} className={area} data-testid="reject-reason" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>{tc("cancel")}</Button>
            <Button variant="pink" type="button" onClick={go} disabled={busy} data-testid="reject-confirm">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{t("rejectConfirm")}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export async function confirmScan(attendanceId: string, side: "in" | "out", done: () => void, msg: string) {
  const r = await reviewLocationAction({ attendanceId, side, decision: "CONFIRMED" });
  if (r.ok) { toast.success(msg); done(); } else toast.error(msg.length ? "✗" : "");
}
