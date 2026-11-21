"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createTeacherAction, updateTeacherAction } from "@/app/actions/admin/people";
import { Field, PhoneInput, TextInput, useErrorText } from "@/components/forms/fields";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useRouter } from "@/i18n/navigation";
import { formatUzPhone } from "@/lib/phone";
import { fieldErrors } from "@/lib/validation";
import { teacherSchema } from "@/lib/validation-admin";
import { PhotoPicker, uploadTeacherPhoto } from "./PhotoPicker";
import { TempPasswordModal } from "./common";

export interface TeacherFormData { id?: string; fullName: string; phone: string; email: string; bio: string; avatarUrl?: string | null }
const empty: TeacherFormData = { fullName: "", phone: "", email: "", bio: "" };

export function TeacherFormModal({ open, onClose, teacher }: { open: boolean; onClose: () => void; teacher?: TeacherFormData }) {
  const t = useTranslations("admin.teachersPage");
  const err = useErrorText();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [v, setV] = useState<TeacherFormData>(empty);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [temp, setTemp] = useState<{ phone: string; password: string; name: string } | null>(null);
  const editing = !!teacher?.id;

  useEffect(() => {
    if (open) { setV(teacher ? { ...teacher, phone: formatUzPhone(teacher.phone) } : empty); setBlob(null); setErrors({}); }
  }, [open, teacher]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = teacherSchema.safeParse(v);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    start(async () => {
      const res = editing ? await updateTeacherAction(teacher!.id!, v) : await createTeacherAction(v);
      if (!res.ok) { setErrors(res.errors); if (res.errors.form) toast.error(err(res.errors.form)); return; }
      if (blob) await uploadTeacherPhoto(res.id, blob);
      toast.success(t(editing ? "toast.updated" : "toast.created"));
      onClose();
      router.refresh();
      if (res.tempPassword) setTemp({ phone: parsed.data.phone, password: res.tempPassword, name: v.fullName });
    });
  }

  return (
    <>
      <Modal open={open} onClose={onClose} title={t(editing ? "form.editTitle" : "form.createTitle")}>
        <form method="post" onSubmit={submit} noValidate className="space-y-4">
          <PhotoPicker name={v.fullName} currentUrl={teacher?.avatarUrl} blob={blob} onBlob={setBlob} label={t(blob || teacher?.avatarUrl ? "form.changePhoto" : "form.choosePhoto")} />
          <Field label={t("form.fullName")} error={err(errors.fullName)} htmlFor="tf-name"><TextInput id="tf-name" value={v.fullName} onChange={(e) => setV({ ...v, fullName: e.target.value })} invalid={!!errors.fullName} /></Field>
          <Field label={t("form.phone")} error={err(errors.phone)} htmlFor="tf-phone"><PhoneInput id="tf-phone" value={v.phone} onChange={(x) => setV({ ...v, phone: x })} invalid={!!errors.phone} /></Field>
          <Field label={t("form.email")} optional error={err(errors.email)} htmlFor="tf-email"><TextInput id="tf-email" type="email" value={v.email} onChange={(e) => setV({ ...v, email: e.target.value })} invalid={!!errors.email} /></Field>
          <Field label={t("form.bio")} optional error={err(errors.bio)} htmlFor="tf-bio">
            <textarea id="tf-bio" rows={3} maxLength={300} value={v.bio} placeholder={t("form.bioPlaceholder")} onChange={(e) => setV({ ...v, bio: e.target.value })}
              className="w-full resize-none rounded-2xl bg-surface-2 px-4 py-3.5 ring-1 ring-line outline-none placeholder:text-muted/70 focus:ring-4 focus:ring-primary/30" />
          </Field>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending}>{pending && <Loader2 className="h-5 w-5 animate-spin" />}{editing ? t("form.editTitle") : t("form.create")}</Button>
          </div>
        </form>
      </Modal>
      <TempPasswordModal
        open={!!temp} onClose={() => setTemp(null)} title={t("temp.title")} text={t("temp.text", { name: temp?.name ?? "" })} phone={temp ? formatUzPhone(temp.phone) : ""} password={temp?.password ?? ""}
        labels={{ phone: t("temp.phone"), password: t("temp.password"), warning: t("temp.warning"), close: t("temp.close") }}
      />
    </>
  );
}
