import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { ReviewPanel } from "@/components/homework/ReviewPanel";
import { submissionForReview } from "@/lib/homework-db";
import { requireUser } from "@/lib/session";

export default async function ReviewPage({ params }: { params: Promise<{ locale: string; id: string; studentId: string }> }) {
  const { locale, id, studentId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const r = await submissionForReview(user, id, studentId);
  if (!r) notFound();
  const s = r.submission;
  const ref = (f: { id: string; originalName: string; size: number; kind: string }) => ({ id: f.id, name: f.originalName, size: f.size, kind: f.kind, href: `/api/homework/file/s/${f.id}` });
  return (
    <ReviewPanel
      d={{
        assignmentId: id, assignmentTitle: r.assignment.title, maxScore: r.assignment.maxScore, assignmentStatus: r.assignment.status, studentId, studentName: r.student.fullName, nextStudentId: r.nextStudentId,
        sub: s ? {
          status: s.status, text: s.textAnswer, link: s.linkUrl, isLate: s.isLate, revisionNo: s.revisionNo, submittedAt: s.submittedAt.toISOString(), score: s.score, feedback: s.feedback, gradedAt: s.gradedAt?.toISOString() ?? null, gradedByName: s.gradedBy?.fullName ?? null,
          files: s.attachments.filter((f) => !f.removedAt).map(ref), removedFiles: s.attachments.filter((f) => f.removedAt).map(ref),
          revisions: s.revisions.map((x) => ({ revisionNo: x.revisionNo, text: x.textAnswer, link: x.linkUrl, fileCount: x.fileCount, isLate: x.isLate, submittedAt: x.submittedAt.toISOString() })),
        } : null,
      }}
    />
  );
}
