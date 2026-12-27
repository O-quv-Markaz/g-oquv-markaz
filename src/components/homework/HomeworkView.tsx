"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { FilePicker, type UploadedFile } from "@/components/homework/FilePicker";
import { FileList, HwBadge, type FileRef } from "@/components/homework/shared";
import { Button } from "@/components/ui/Button";
import { submitWorkAction } from "@/app/actions/homework";
import { Link, useRouter } from "@/i18n/navigation";
import { HW_LIMITS, dueState, formatDateTime } from "@/lib/homework-core";
import { cn } from "@/lib/utils";

export interface ViewData {
  id: string; title: string; description: string; groupName: string; teacherName: string | null; dueAt: string | null; maxScore: number; allowLate: boolean; status: string;
  attachments: FileRef[]; lesson: { id: string; courseId: string; title: string } | null; material: { id: string; title: string } | null;
  work: null | { text: string; link: string | null; submittedAt: string; isLate: boolean; revisionNo: number; status: string; score: number | null; feedback: string; gradedAt: string | null; files: FileRef[] };
  canSend: boolean; blocked: string | null; wouldBeLate: boolean; now: string;
}

/** One task for the student: description + teacher's files, their own work, the grade and feedback, and the submit form while sending is allowed. */
export function HomeworkView({ d, readOnly = false, backHref = "/homework" }: { d: ViewData; readOnly?: boolean; backHref?: string }) {
  const t = useTranslations("hw");
  const te = useTranslations("hw.err");
  const locale = useLocale();
  const router = useRouter();
  const due = d.dueAt ? new Date(d.dueAt) : null;
  const ds = d.work && !["RETURNED"].includes(d.work.status) ? "later" : dueState(due, new Date(d.now));
  const [text, setText] = useState(d.work?.text ?? "");
  const [link, setLink] = useState(d.work?.link ?? "");
  const [keep, setKeep] = useState<string[]>(d.work?.files.map((f) => f.id) ?? []);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (busy || uploading) return;
    setBusy(true); setError(undefined);
    try {
      const r = await submitWorkAction(d.id, { text, link, keepFileIds: keep, newFiles: files.map((f) => ({ key: f.key, name: f.name })) });
      if (r.ok) {
        toast.success(t(d.work ? "view.resent" : "view.sent")); if ("isLate" in r && r.isLate) toast.message(t("view.sentLate"));
        setFiles([]); router.refresh();
      } else setError(te((r.code in ERR_KEYS ? r.code : "generic") as never));
    } catch { setError(te("generic")); } finally { setBusy(false); }
  }

  const w = d.work;
  const status = w ? w.status : d.blocked === "closed" ? "MISSED" : ds === "overdue" ? "OVERDUE" : "TODO";
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="hw-view">
      <PageHeader back={<Link href={backHref as never} className="mb-2 inline-block text-sm font-semibold text-primary hover:underline">← {t("view.back")}</Link>} title={d.title} actions={<HwBadge kind="status" value={status} />} />

      <section className="card space-y-3 p-5">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <div><dt className="text-muted">{t("view.group")}</dt><dd className="font-semibold">{d.groupName}</dd></div>
          {d.teacherName && <div><dt className="text-muted">{t("view.teacher")}</dt><dd className="font-semibold">{d.teacherName}</dd></div>}
          <div><dt className="text-muted">{t("view.due")}</dt><dd className={cn("font-semibold", ds === "overdue" && "text-pink", ds === "soon" && "text-coral")}>{due ? formatDateTime(locale, due) : t("due.none")}</dd></div>
          <div><dt className="text-muted">{t("view.maxScore")}</dt><dd className="font-semibold">{d.maxScore}</dd></div>
        </dl>
        <h2 className="pt-2 text-lg font-semibold">{t("view.description")}</h2>
        {d.description ? <p className="whitespace-pre-wrap break-words">{d.description}</p> : <p className="text-muted">{t("view.noDescription")}</p>}
        {!readOnly && (d.lesson || d.material) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {d.lesson && <Link href={`/learn/${d.lesson.courseId}/${d.lesson.id}`} className="rounded-2xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/20">{t("view.lesson")}: {d.lesson.title}</Link>}
            {d.material && <Link href={`/library/${d.material.id}`} className="rounded-2xl bg-primary/10 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/20">{t("view.material")}: {d.material.title}</Link>}
          </div>
        )}
        {d.attachments.length > 0 && (<><h3 className="pt-1 font-display font-semibold">{t("view.attachments")}</h3><FileList files={d.attachments} /></>)}
      </section>

      {w?.status === "GRADED" && (
        <section className="card border-2 border-mint/40 p-5" data-testid="hw-grade">
          <h2 className="text-lg font-semibold">{t("view.gradedTitle")}</h2>
          <p className="mt-1 font-display text-4xl font-bold text-[#058a68] dark:text-mint">{t("score", { score: w.score ?? 0, max: d.maxScore })}</p>
          <h3 className="mt-3 font-display font-semibold">{t("view.feedback")}</h3>
          {w.feedback ? <p className="whitespace-pre-wrap break-words">{w.feedback}</p> : <p className="text-muted">{t("view.noFeedback")}</p>}
          {w.gradedAt && <p className="mt-2 text-sm text-muted">{t("view.gradedAt", { date: formatDateTime(locale, w.gradedAt) })}</p>}
        </section>
      )}
      {w?.status === "RETURNED" && (
        <section className="card border-2 border-pink/40 p-5" data-testid="hw-returned">
          <p className="font-semibold text-[#b3205c] dark:text-pink">{t("view.returnedNote")}</p>
          {w.feedback && <p className="mt-2 whitespace-pre-wrap break-words">{w.feedback}</p>}
        </section>
      )}

      {w && (
        <section className="card space-y-2 p-5">
          <h2 className="text-lg font-semibold">{t("view.yourWork")}</h2>
          <p className="text-sm text-muted">{t("view.submittedAt")}: {formatDateTime(locale, w.submittedAt)} · {t("view.revision", { n: w.revisionNo })}{w.isLate ? ` · ${t("late")}` : ""}</p>
          {w.text && <p className="whitespace-pre-wrap break-words rounded-2xl bg-surface-2 p-3">{w.text}</p>}
          {w.link && <a href={w.link} target="_blank" rel="noopener noreferrer nofollow" className="block truncate font-semibold text-primary hover:underline">{w.link}</a>}
          <FileList files={w.files} />
        </section>
      )}

      {readOnly ? null : d.canSend ? (
        <form onSubmit={send} className="card space-y-4 p-5" data-testid="hw-form" noValidate>
          <h2 className="text-lg font-semibold">{t("view.yourWork")}</h2>
          {d.wouldBeLate && <p role="status" className="rounded-2xl bg-coral/15 p-3 text-sm font-semibold text-[#b24a22] dark:text-coral">{t("view.lateWarn")}</p>}
          {w && w.status !== "RETURNED" && <p className="text-sm text-muted">{t("view.waitingNote")}</p>}
          <Field label={t("view.text")} htmlFor="hw-text" optional>
            <textarea id="hw-text" value={text} onChange={(e) => setText(e.target.value)} rows={6} maxLength={HW_LIMITS.text} placeholder={t("view.textPlaceholder")} className="w-full rounded-2xl bg-surface-2 px-4 py-3.5 text-base ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
          </Field>
          <Field label={t("view.link")} htmlFor="hw-link" optional>
            <TextInput id="hw-link" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={HW_LIMITS.link} placeholder={t("view.linkPlaceholder")} />
          </Field>
          <Field label={t("view.files")} optional>
            <FilePicker scope="submission" existing={w?.files.map((f) => ({ id: f.id, name: f.name, size: f.size })) ?? []} keep={keep} onKeep={setKeep} files={files} onFiles={setFiles} max={HW_LIMITS.filesPerSubmission} disabled={busy} onBusy={setUploading} />
          </Field>
          {error && <p role="alert" className="text-sm font-semibold text-pink">{error}</p>}
          <Button type="submit" disabled={busy || uploading} className="w-full sm:w-auto" data-testid="hw-submit">
            {busy && <Loader2 className="h-5 w-5 animate-spin" />}{busy ? t("view.sending") : t(w ? "view.resubmit" : "view.submit")}
          </Button>
        </form>
      ) : d.blocked ? (
        <p className="card p-5 font-semibold text-muted" data-testid="hw-blocked">{t(`view.blocked.${d.blocked}` as never)}</p>
      ) : null}
    </div>
  );
}
const ERR_KEYS: Record<string, true> = { forbidden: true, notFound: true, invalid: true, notPublished: true, closed: true, pastDeadline: true, graded: true, empty: true, tooManyFiles: true, badFile: true, badLink: true };
