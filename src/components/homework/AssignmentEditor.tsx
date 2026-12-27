"use client";

import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { createAssignmentAction, updateAssignmentAction } from "@/app/actions/homework";
import { PageHeader } from "@/components/admin/common";
import { Field, SelectInput, TextInput } from "@/components/forms/fields";
import { FilePicker, type ExistingFile, type UploadedFile } from "@/components/homework/FilePicker";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { HW_LIMITS } from "@/lib/homework-core";

export interface EditorInitial {
  id?: string; title: string; description: string; groupId: string; lessonId: string; materialId: string; dueAtLocal: string; maxScore: number; allowLate: boolean;
  status?: string; attachments: ExistingFile[]; groupLocked: boolean;
}
const ERR = ["forbidden", "notFound", "invalid", "tooManyFiles", "badFile", "groupLocked", "scoreBelowGraded"];

/** Create or edit a task. Saving never publishes by itself: a new task starts as a draft and is published from its page. */
export function AssignmentEditor({ initial, groups, lessons, materials }: { initial: EditorInitial; groups: { id: string; name: string }[]; lessons: { id: string; title: string }[]; materials: { id: string; title: string }[] }) {
  const t = useTranslations("hw.staff.edit");
  const te = useTranslations("hw.err");
  const router = useRouter();
  const [f, setF] = useState(initial);
  const [keep, setKeep] = useState(initial.attachments.map((a) => a.id));
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const set = <K extends keyof EditorInitial>(k: K, v: EditorInitial[K]) => setF((p) => ({ ...p, [k]: v }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uploading) return;
    setBusy(true); setError(undefined);
    try {
      const body = { title: f.title, description: f.description, groupId: f.groupId, courseId: null, lessonId: f.lessonId || null, materialId: f.materialId || null, dueAt: f.dueAtLocal || null, maxScore: Number(f.maxScore), allowLate: f.allowLate, keepAttachmentIds: keep, newFiles: files.map((x) => ({ key: x.key, name: x.name })) };
      const r = f.id ? await updateAssignmentAction(f.id, body) : await createAssignmentAction(body);
      if (r.ok) { toast.success(t("saved")); router.push((`/admin/homework/${"id" in r ? r.id : f.id}`) as never); router.refresh(); }
      else setError(te((ERR.includes(r.code) ? r.code : "invalid") as never));
    } catch { setError(te("generic")); } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader back={<Link href={"/admin/homework" as never} className="mb-2 inline-block text-sm font-semibold text-primary hover:underline">← {t("back")}</Link>} title={t(f.id ? "editTitle" : "newTitle")} />
      <form onSubmit={save} className="card space-y-4 p-5" data-testid="hw-editor" noValidate>
        <Field label={t("title")} htmlFor="hw-title"><TextInput id="hw-title" value={f.title} onChange={(e) => set("title", e.target.value)} maxLength={HW_LIMITS.title} required data-testid="hw-title" /></Field>
        <Field label={t("description")} htmlFor="hw-desc" optional>
          <textarea id="hw-desc" value={f.description} onChange={(e) => set("description", e.target.value)} rows={6} maxLength={HW_LIMITS.description} className="w-full rounded-2xl bg-surface-2 px-4 py-3.5 text-base ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("group")} htmlFor="hw-group" hint={f.groupLocked ? t("groupLocked") : undefined}>
            <SelectInput id="hw-group" value={f.groupId} onChange={(e) => set("groupId", e.target.value)} disabled={f.groupLocked} data-testid="hw-group">
              <option value="">{t("pickGroup")}</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </SelectInput>
          </Field>
          <Field label={t("maxScore")} htmlFor="hw-max"><TextInput id="hw-max" type="number" inputMode="numeric" min={1} max={HW_LIMITS.maxScore} value={f.maxScore} onChange={(e) => set("maxScore", Number(e.target.value))} data-testid="hw-max" /></Field>
          <Field label={t("due")} htmlFor="hw-due" optional hint={t("dueHint")}><TextInput id="hw-due" type="datetime-local" value={f.dueAtLocal} onChange={(e) => set("dueAtLocal", e.target.value)} data-testid="hw-due" /></Field>
          <Field label={t("allowLate")} htmlFor="hw-late">
            <label className="flex min-h-12 items-center gap-3 rounded-2xl bg-surface-2 px-4 ring-1 ring-line"><input id="hw-late" type="checkbox" checked={f.allowLate} onChange={(e) => set("allowLate", e.target.checked)} className="h-5 w-5 accent-[rgb(var(--primary))]" /><span className="text-sm">{t("allowLateText")}</span></label>
          </Field>
          <Field label={t("lesson")} htmlFor="hw-lesson" optional><SelectInput id="hw-lesson" value={f.lessonId} onChange={(e) => set("lessonId", e.target.value)}><option value="">{t("none")}</option>{lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</SelectInput></Field>
          <Field label={t("material")} htmlFor="hw-material" optional><SelectInput id="hw-material" value={f.materialId} onChange={(e) => set("materialId", e.target.value)}><option value="">{t("none")}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</SelectInput></Field>
        </div>
        <Field label={t("files")} optional>
          <FilePicker scope="assignment" existing={initial.attachments} keep={keep} onKeep={setKeep} files={files} onFiles={setFiles} max={HW_LIMITS.filesPerAssignment} disabled={busy} onBusy={setUploading} />
        </Field>
        {error && <p role="alert" className="text-sm font-semibold text-pink">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy || uploading || !f.title.trim() || !f.groupId} data-testid="hw-save">{busy && <Loader2 className="h-5 w-5 animate-spin" />}{t(f.id ? "save" : "create")}</Button>
          {!f.id && <span className="text-sm text-muted">{t("draftNote")}</span>}
        </div>
      </form>
    </div>
  );
}
