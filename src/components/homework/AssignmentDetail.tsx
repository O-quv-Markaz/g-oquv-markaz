"use client";

import { Pencil } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { deleteAssignmentAction, setAssignmentStatusAction } from "@/app/actions/homework";
import { ConfirmDialog, PageHeader } from "@/components/admin/common";
import { FileList, HwBadge, type FileRef } from "@/components/homework/shared";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { canChangeStatus, formatDateTime, submitRate } from "@/lib/homework-core";
import { cn } from "@/lib/utils";

export interface QueueItem { studentId: string; name: string; state: string; isLate: boolean; submittedAt: string | null; score: number | null; revisionNo: number; overdue: boolean }
export interface DetailData {
  id: string; title: string; description: string; status: string; groupName: string; teacherName: string | null; dueAt: string | null; maxScore: number; allowLate: boolean;
  attachments: FileRef[]; lessonTitle: string | null; materialTitle: string | null; counts: { students: number; submitted: number; toReview: number; graded: number }; queue: QueueItem[];
}

/** One task for the staff: status actions, the facts, and the review queue (unreviewed work first, then returned, missing, graded). */
export function AssignmentDetail({ d }: { d: DetailData }) {
  const t = useTranslations("hw.staff");
  const th = useTranslations("hw");
  const te = useTranslations("hw.err");
  const locale = useLocale();
  const router = useRouter();
  const [pending, start] = useTransition();
  const [askDelete, setAskDelete] = useState(false);
  const change = (to: string) => start(async () => {
    const r = await setAssignmentStatusAction(d.id, to);
    if (r.ok) { toast.success(t("statusChanged")); router.refresh(); } else toast.error(te((["hasSubmissions", "badStatus", "forbidden"].includes(r.code) ? r.code : "generic") as never));
  });
  const can = (to: string) => canChangeStatus(d.status, to, d.counts.submitted);
  const rate = submitRate(d.counts.submitted, d.counts.students);
  const actions = (
    <>
      {can("PUBLISHED") && <Button type="button" disabled={pending} onClick={() => change("PUBLISHED")} data-testid="hw-publish">{t(d.status === "CLOSED" ? "reopen" : "publish")}</Button>}
      {can("CLOSED") && <Button type="button" variant="ghost" disabled={pending} onClick={() => change("CLOSED")} data-testid="hw-close">{t("close")}</Button>}
      {d.status === "PUBLISHED" && can("DRAFT") && <Button type="button" variant="ghost" disabled={pending} onClick={() => change("DRAFT")}>{t("unpublish")}</Button>}
      <Link href={`/admin/homework/${d.id}/edit` as never} className="inline-flex min-h-11 items-center gap-2 rounded-2xl px-4 py-2 font-display text-sm font-semibold text-primary ring-1 ring-primary/40 hover:bg-primary/10"><Pencil className="h-4 w-4" />{t("editBtn")}</Link>
      {d.status === "DRAFT" && <Button type="button" variant="ghost" disabled={pending} onClick={() => setAskDelete(true)}>{t("delete")}</Button>}
    </>
  );
  return (
    <div className="space-y-5" data-testid="hw-detail">
      <PageHeader back={<Link href={"/admin/homework" as never} className="mb-2 inline-block text-sm font-semibold text-primary hover:underline">← {t("back")}</Link>} title={d.title} actions={actions} />
      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center gap-3"><HwBadge kind="astatus" value={d.status} /><span className="text-sm text-muted">{d.groupName}{d.teacherName ? ` · ${d.teacherName}` : ""}</span></div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
          <div><dt className="text-muted">{th("view.due")}</dt><dd className="font-semibold">{d.dueAt ? formatDateTime(locale, d.dueAt) : th("due.none")}</dd></div>
          <div><dt className="text-muted">{th("view.maxScore")}</dt><dd className="font-semibold">{d.maxScore}</dd></div>
          <div><dt className="text-muted">{t("edit.allowLate")}</dt><dd className="font-semibold">{t(d.allowLate ? "yes" : "no")}</dd></div>
          {d.lessonTitle && <div><dt className="text-muted">{th("view.lesson")}</dt><dd className="font-semibold">{d.lessonTitle}</dd></div>}
          {d.materialTitle && <div><dt className="text-muted">{th("view.material")}</dt><dd className="font-semibold">{d.materialTitle}</dd></div>}
        </dl>
        {d.description && <p className="whitespace-pre-wrap break-words">{d.description}</p>}
        <FileList files={d.attachments} />
      </section>
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="hw-counts">
        <div className="card p-4"><p className="text-sm text-muted">{t("counts.submitted")}</p><p className="font-display text-2xl font-bold">{d.counts.submitted} / {d.counts.students}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{t("counts.rate")}</p><p className="font-display text-2xl font-bold">{rate === null ? "–" : `${rate}%`}</p></div>
        <div className={cn("card p-4", d.counts.toReview > 0 && "ring-2 ring-coral/50")}><p className="text-sm text-muted">{t("counts.toReview")}</p><p className={cn("font-display text-2xl font-bold", d.counts.toReview > 0 && "text-coral")}>{d.counts.toReview}</p></div>
        <div className="card p-4"><p className="text-sm text-muted">{t("counts.graded")}</p><p className="font-display text-2xl font-bold">{d.counts.graded}</p></div>
      </section>
      <section className="card overflow-hidden" data-testid="hw-queue">
        <h2 className="p-5 pb-3 text-lg font-semibold">{t("queue")}</h2>
        {d.queue.length === 0 ? <p className="p-5 pt-0 text-muted">{t("noStudents")}</p> : (
          <ul className="divide-y divide-line/60">
            {d.queue.map((q) => {
              const canOpen = q.state !== "MISSING";
              const row = (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3">
                  <span className="min-w-0 flex-1 truncate font-semibold">{q.name}</span>
                  <HwBadge kind="queue" value={q.state} />
                  {q.isLate && <span className="text-xs font-bold text-coral">{th("late")}</span>}
                  {q.overdue && <span className="text-xs font-bold text-pink">{th("due.overdue")}</span>}
                  <span className="w-28 text-sm text-muted">{q.submittedAt ? formatDateTime(locale, q.submittedAt) : "–"}</span>
                  <span className="w-20 text-right font-display font-bold">{q.score !== null ? th("score", { score: q.score, max: d.maxScore }) : ""}</span>
                </div>
              );
              return <li key={q.studentId} data-testid="hw-queue-row" data-state={q.state}>{canOpen ? <Link href={`/admin/homework/${d.id}/review/${q.studentId}` as never} className="block hover:bg-primary/5">{row}</Link> : row}</li>;
            })}
          </ul>
        )}
      </section>
      <ConfirmDialog open={askDelete} onClose={() => setAskDelete(false)} title={t("deleteTitle")} text={t("deleteText")} confirmLabel={t("delete")} danger
        onConfirm={async () => { const r = await deleteAssignmentAction(d.id); if (r.ok) { router.push("/admin/homework" as never); router.refresh(); } else { toast.error(te("generic")); setAskDelete(false); } }} />
    </div>
  );
}
