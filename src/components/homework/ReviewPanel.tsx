"use client";

import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { gradeSubmissionAction, returnSubmissionAction } from "@/app/actions/homework";
import { PageHeader } from "@/components/admin/common";
import { Field, TextInput } from "@/components/forms/fields";
import { FileList, HwBadge, type FileRef } from "@/components/homework/shared";
import { Button } from "@/components/ui/Button";
import { Link, useRouter } from "@/i18n/navigation";
import { HW_LIMITS, formatDateTime } from "@/lib/homework-core";

export interface ReviewData {
  assignmentId: string; assignmentTitle: string; maxScore: number; assignmentStatus: string; studentId: string; studentName: string; nextStudentId: string | null;
  sub: null | { status: string; text: string; link: string | null; isLate: boolean; revisionNo: number; submittedAt: string; score: number | null; feedback: string; gradedAt: string | null; gradedByName: string | null; files: FileRef[];
    revisions: { revisionNo: number; text: string; link: string | null; fileCount: number; isLate: boolean; submittedAt: string }[]; removedFiles: FileRef[] };
}
const ERR = ["scoreInvalid", "scoreTooHigh", "feedbackRequired", "notSubmitted", "returned", "forbidden", "notFound", "closed", "notPublished"];

/** The teacher's view of one student's work: the answer, files, older versions, and the score + feedback form (or "return for rework"). */
export function ReviewPanel({ d }: { d: ReviewData }) {
  const t = useTranslations("hw.staff.review");
  const th = useTranslations("hw");
  const te = useTranslations("hw.err");
  const locale = useLocale();
  const router = useRouter();
  const s = d.sub;
  const [score, setScore] = useState(s?.score !== null && s?.score !== undefined ? String(s.score) : "");
  const [feedback, setFeedback] = useState(s?.feedback ?? "");
  const [busy, setBusy] = useState<"grade" | "return" | null>(null);
  const [error, setError] = useState<string | undefined>();
  const back = `/admin/homework/${d.assignmentId}` as never;

  async function run(kind: "grade" | "return") {
    if (busy) return;
    setBusy(kind); setError(undefined);
    try {
      const r = kind === "grade"
        ? await gradeSubmissionAction(d.assignmentId, d.studentId, { score: score.trim() === "" ? null : Number(score), feedback })
        : await returnSubmissionAction(d.assignmentId, d.studentId, feedback);
      if (r.ok) {
        toast.success(t(kind === "grade" ? "graded" : "returned") + (kind === "grade" && (r as { xp?: number }).xp ? ` · +${(r as { xp?: number }).xp} XP` : ""));
        if (d.nextStudentId) router.push(`/admin/homework/${d.assignmentId}/review/${d.nextStudentId}` as never); else router.push(back);
        router.refresh();
      } else setError(te((ERR.includes(r.code) ? r.code : "generic") as never));
    } catch { setError(te("generic")); } finally { setBusy(null); }
  }
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="hw-review">
      <PageHeader back={<Link href={back} className="mb-2 inline-block text-sm font-semibold text-primary hover:underline">← {d.assignmentTitle}</Link>} title={d.studentName} subtitle={t("subtitle", { max: d.maxScore })} actions={s ? <HwBadge kind="status" value={s.status} /> : undefined} />
      {!s ? <p className="card p-5 text-muted">{th("view.noWork")}</p> : (
        <>
          <section className="card space-y-2 p-5">
            <h2 className="text-lg font-semibold">{t("answer")}</h2>
            <p className="text-sm text-muted">{th("view.submittedAt")}: {formatDateTime(locale, s.submittedAt)} · {th("view.revision", { n: s.revisionNo })}{s.isLate ? ` · ${th("late")}` : ""}</p>
            {s.text ? <p className="whitespace-pre-wrap break-words rounded-2xl bg-surface-2 p-3" data-testid="hw-answer">{s.text}</p> : null}
            {s.link && <a href={s.link} target="_blank" rel="noopener noreferrer nofollow" className="block truncate font-semibold text-primary hover:underline">{s.link}</a>}
            <FileList files={s.files} />
            {!s.text && !s.link && s.files.length === 0 && <p className="text-muted">{t("emptyAnswer")}</p>}
          </section>
          <section className="card space-y-4 p-5">
            <h2 className="text-lg font-semibold">{t("gradeTitle")}</h2>
            <Field label={t("score", { max: d.maxScore })} htmlFor="hw-score">
              <TextInput id="hw-score" type="number" inputMode="numeric" min={0} max={d.maxScore} value={score} onChange={(e) => setScore(e.target.value)} data-testid="hw-score" />
            </Field>
            <Field label={th("view.feedback")} htmlFor="hw-feedback" optional>
              <textarea id="hw-feedback" value={feedback} onChange={(e) => setFeedback(e.target.value)} rows={4} maxLength={HW_LIMITS.feedback} data-testid="hw-feedback" className="w-full rounded-2xl bg-surface-2 px-4 py-3.5 text-base ring-1 ring-line outline-none focus:ring-4 focus:ring-primary/30" />
            </Field>
            {s.status === "GRADED" && <p className="text-sm text-muted">{t("regradeNote")}{s.gradedByName ? ` (${s.gradedByName})` : ""}</p>}
            {error && <p role="alert" className="text-sm font-semibold text-pink">{error}</p>}
            <div className="flex flex-wrap gap-3">
              <Button type="button" disabled={!!busy} onClick={() => void run("grade")} data-testid="hw-grade-btn">{busy === "grade" && <Loader2 className="h-5 w-5 animate-spin" />}{t(s.status === "GRADED" ? "regrade" : "grade")}</Button>
              {d.assignmentStatus === "PUBLISHED" && s.status !== "RETURNED" && <Button type="button" variant="ghost" disabled={!!busy} onClick={() => void run("return")} data-testid="hw-return-btn">{busy === "return" && <Loader2 className="h-5 w-5 animate-spin" />}{t("return")}</Button>}
            </div>
            <p className="text-xs text-muted">{t("returnHint")}</p>
          </section>
          {s.revisions.length > 1 && (
            <section className="card space-y-3 p-5" data-testid="hw-history">
              <h2 className="text-lg font-semibold">{t("history")}</h2>
              <ul className="space-y-2">
                {s.revisions.map((r) => (
                  <li key={r.revisionNo} className="rounded-2xl bg-surface-2 p-3 text-sm">
                    <p className="font-semibold">{th("view.revision", { n: r.revisionNo })} · {formatDateTime(locale, r.submittedAt)}{r.isLate ? ` · ${th("late")}` : ""}</p>
                    {r.text && <p className="mt-1 whitespace-pre-wrap break-words text-muted">{r.text}</p>}
                    {r.link && <p className="mt-1 truncate text-muted">{r.link}</p>}
                    <p className="mt-1 text-xs text-muted">{th("student.files", { count: r.fileCount })}</p>
                  </li>
                ))}
              </ul>
              {s.removedFiles.length > 0 && (<><h3 className="font-display font-semibold">{t("oldFiles")}</h3><FileList files={s.removedFiles} /></>)}
            </section>
          )}
        </>
      )}
      <div className="flex justify-between gap-3 text-sm font-semibold">
        <Link href={back} className="text-primary hover:underline">← {t("backToQueue")}</Link>
        {d.nextStudentId && <Link href={`/admin/homework/${d.assignmentId}/review/${d.nextStudentId}` as never} className="text-primary hover:underline" data-testid="hw-next">{t("next")} →</Link>}
      </div>
    </div>
  );
}
