"use client";

import { KeyRound, Pencil, Power, PowerOff, Archive } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { resetStudentPasswordAction, resetTeacherPasswordAction, setStudentStatusAction, setTeacherStatusAction } from "@/app/actions/admin/people";
import { Button } from "@/components/ui/Button";
import { useRouter } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import { ConfirmDialog, TempPasswordModal } from "./common";
import { TelegramCodeButton } from "./TelegramCodeButton";
import { StudentFormModal, type StudentFormData } from "./StudentFormModal";
import { TeacherFormModal, type TeacherFormData } from "./TeacherFormModal";

type Kind = "teacher" | "student";
type Person = { id: string; fullName: string; phone: string; status: string };

/** Edit / deactivate / reactivate / archive / reset-password buttons shared by teacher and student pages. */
export function PersonActions({ kind, person, teacherForm, studentForm }: { kind: Kind; person: Person; teacherForm?: TeacherFormData; studentForm?: StudentFormData }) {
  const tt = useTranslations("admin.teachersPage");
  const ts = useTranslations("admin.studentsPage");
  const tr = kind === "teacher" ? tt : ts;
  const tg = useTranslations("auth.errors");
  const tc = useTranslations("common");
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState<null | "deactivate" | "archive" | "reset">(null);
  const [temp, setTemp] = useState<string | null>(null);

  const setStatus = async (status: "ACTIVE" | "INACTIVE" | "ARCHIVED", toastKey: string) => {
    const res = kind === "teacher" ? await setTeacherStatusAction(person.id, status) : await setStudentStatusAction(person.id, status);
    if (res.ok) { toast.success(tr(`toast.${toastKey}` as never)); router.refresh(); } else toast.error(tg("generic"));
    setConfirm(null);
  };
  const reset = async () => {
    const res = kind === "teacher" ? await resetTeacherPasswordAction(person.id) : await resetStudentPasswordAction(person.id);
    setConfirm(null);
    if (res.ok && res.tempPassword) { setTemp(res.tempPassword); toast.success(tr("toast.reset")); }
  };
  const active = person.status === "ACTIVE";

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="ghost" type="button" onClick={() => setEdit(true)} data-testid="edit-person"><Pencil className="h-4 w-4" />{tc("edit")}</Button>
      <Button variant="ghost" type="button" onClick={() => setConfirm("reset")} data-testid="reset-password"><KeyRound className="h-4 w-4" />{tr("actions.resetPassword")}</Button>
      {active && <TelegramCodeButton userId={person.id} name={person.fullName} />}
      {active ? (
        <Button variant="ghost" type="button" onClick={() => setConfirm("deactivate")} data-testid="deactivate"><PowerOff className="h-4 w-4" />{tr("actions.deactivate")}</Button>
      ) : person.status === "INACTIVE" ? (
        <Button variant="ghost" type="button" onClick={() => void setStatus("ACTIVE", "reactivated")} data-testid="reactivate"><Power className="h-4 w-4" />{tr("actions.reactivate")}</Button>
      ) : null}
      {kind === "student" && person.status !== "ARCHIVED" && (
        <Button variant="ghost" type="button" onClick={() => setConfirm("archive")} data-testid="archive"><Archive className="h-4 w-4" />{ts("actions.archive")}</Button>
      )}
      {person.status === "ARCHIVED" && (
        <Button variant="ghost" type="button" onClick={() => void setStatus("ACTIVE", "reactivated")}><Power className="h-4 w-4" />{tr("actions.reactivate")}</Button>
      )}

      {kind === "teacher" && teacherForm && <TeacherFormModal open={edit} onClose={() => setEdit(false)} teacher={teacherForm} />}
      {kind === "student" && studentForm && <StudentFormModal open={edit} onClose={() => setEdit(false)} student={studentForm} groups={[]} />}

      <ConfirmDialog open={confirm === "deactivate"} onClose={() => setConfirm(null)} danger title={tr("confirmDeactivate.title")} text={tr("confirmDeactivate.text", { name: person.fullName })} confirmLabel={tr("actions.deactivate")} onConfirm={() => setStatus("INACTIVE", "deactivated")} />
      {kind === "student" && <ConfirmDialog open={confirm === "archive"} onClose={() => setConfirm(null)} danger title={ts("confirmArchive.title")} text={ts("confirmArchive.text", { name: person.fullName })} confirmLabel={ts("actions.archive")} onConfirm={() => setStatus("ARCHIVED", "archived")} />}
      <ConfirmDialog open={confirm === "reset"} onClose={() => setConfirm(null)} title={tr("confirmReset.title")} text={tr("confirmReset.text", { name: person.fullName })} confirmLabel={tr("actions.resetPassword")} onConfirm={reset} />
      <TempPasswordModal
        open={!!temp} onClose={() => setTemp(null)} title={tt("temp.title")} text={tr("temp.text", { name: person.fullName })} phone={formatUzPhone(person.phone)} password={temp ?? ""}
        labels={{ phone: tt("temp.phone"), password: tt("temp.password"), warning: tt("temp.warning"), close: tt("temp.close") }}
      />
    </div>
  );
}
