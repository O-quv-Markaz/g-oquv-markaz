"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createStudentAction, updateStudentAction } from "@/app/actions/admin/people";
import { Field, PhoneInput, SelectInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import { fieldErrors, isMinor } from "@/lib/validation";
import { studentSchema } from "@/lib/validation-admin";
import { ConfirmDialog, TempPasswordModal } from "./common";

export interface StudentFormData { id?: string; fullName: string; phone: string; email: string; dateOfBirth: string; guardianPhone: string; groupId: string }
export interface GroupOption { id: string; name: string; level: string | null }
const empty: StudentFormData = { fullName: "", phone: "", email: "", dateOfBirth: "", guardianPhone: "", groupId: "" };

export function StudentFormModal({ open, onClose, student, groups }: { open: boolean; onClose: () => void; student?: StudentFormData; groups: GroupOption[] }) {
  const t = useTranslations("admin.studentsPage");
  const tt = useTranslations("admin.teachersPage");
  const tv = useTranslations("validation");
  const err = useErrorText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState<StudentFormData>(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [temp, setTemp] = useState<{ phone: string; password: string; name: string } | null>(null);
  const [overConfirm, setOverConfirm] = useState(false);
  const editing = !!student?.id;

  useEffect(() => {
    if (open) { setV(student ? { ...student, phone: formatUzPhone(student.phone), guardianPhone: student.guardianPhone ? formatUzPhone(student.guardianPhone) : "" } : empty); setErrors({}); }
  }, [open, student]);

  function run(allowOver: boolean) {
    const parsed = studentSchema.safeParse(v);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    start(async () => {
      const res = editing ? await updateStudentAction(student!.id!, v) : await createStudentAction(v, allowOver);
      if (!res.ok) {
        if (res.needsConfirm) return setOverConfirm(true);
        setErrors(res.errors);
        if (res.errors.form) toast.error(err(res.errors.form));
        return;
      }
      toast.success(t(editing ? "toast.updated" : "toast.created"));
      onClose(); router.refresh();
      if (res.tempPassword) setTemp({ phone: parsed.data.phone, password: res.tempPassword, name: v.fullName });
    });
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={t(editing ? "form.editTitle" : "form.createTitle")}>
        <form method="post" onSubmit={(e) => { e.preventDefault(); run(false); }} noValidate className="space-y-4">
          <Field label={t("form.fullName")} error={err(errors.fullName)} htmlFor="sf-name"><TextInput id="sf-name" value={v.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} invalid={!!errors.fullName} /></Field>
          <Field label={t("form.phone")} error={err(errors.phone)} htmlFor="sf-phone"><PhoneInput id="sf-phone" value={v.phone} onChange={(x) => setV({ ...v, phone: x })} invalid={!!errors.phone} /></Field>
          <Field label={t("form.email")} optional error={err(errors.email)} htmlFor="sf-email"><TextInput id="sf-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} invalid={!!errors.email} /></Field>
          <Field label={t("form.dob")} error={err(errors.dateOfBirth)} htmlFor="sf-dob"><TextInput id="sf-dob" type="date" max={new Date().toISOString().slice(0, 10)} value={v.dateOfBirth} onChange={(e) => setV({ ...v, dateOfBirth: e.target.value })} invalid={!!errors.dateOfBirth} /></Field>
          <Field label={t("form.guardian")} optional error={err(errors.guardianPhone)} htmlFor="sf-guardian" hint={isMinor(v.dateOfBirth) && !v.guardianPhone ? <span className="font-semibold text-coral">{t("form.minor")}</span> : undefined}>
            <PhoneInput id="sf-guardian" value={v.guardianPhone} onChange={(x) => setV({ ...v, guardianPhone: x })} invalid={!!errors.guardianPhone} />
          </Field>
          {!editing && (
            <Field label={t("form.group")} optional error={errors.groupId ? tv(errors.groupId as never) : undefined} htmlFor="sf-group">
              <SelectInput id="sf-group" value={v.groupId} onChange={(e) => setV({ ...v, groupId: e.target.value })}>
                <option value="">{t("form.noGroup")}</option>
                {groups.map((g) => <option key={g.id} value={g.id}>{g.name}{g.level ? ` · ${g.level}` : ""}</option>)}
              </SelectInput>
            </Field>
          )}
          <div className="flex justify-end">
            <Button type="submit" disabled={pending} data-testid="save-student">{pending && <Loader2 className="h-5 w-5 animate-spin" />}{editing ? t("form.editTitle") : t("form.create")}</Button>
          </div>
        </form>
      </Modal>
      <ConfirmDialog open={overConfirm} onClose={() => setOverConfirm(false)} title={tv("overCapacity")} text={tv("overCapacity")} confirmLabel={t("form.create")} onConfirm={() => { setOverConfirm(false); run(true); }} />
      <TempPasswordModal
        open={!!temp} onClose={() => setTemp(null)} title={t("temp.title")} text={t("temp.text", { name: temp?.name ?? "" })} phone={temp ? formatUzPhone(temp.phone) : ""} password={temp?.password ?? ""}
        labels={{ phone: tt("temp.phone"), password: tt("temp.password"), warning: tt("temp.warning"), close: tt("temp.close") }}
      />
    </>
  );
}
