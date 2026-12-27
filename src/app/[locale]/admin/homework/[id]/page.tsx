import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { AssignmentDetail } from "@/components/homework/AssignmentDetail";
import { assignmentForStaff } from "@/lib/homework-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function AdminHomeworkDetailPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const r = await assignmentForStaff(user, id, getNow());
  if (!r) notFound(); // someone else's group looks exactly like a missing one
  const a = r.assignment;
  return (
    <AssignmentDetail
      d={{
        id: a.id, title: a.title, description: a.description, status: a.status, groupName: a.group.name, teacherName: a.group.teacher?.fullName ?? null, dueAt: a.dueAt?.toISOString() ?? null, maxScore: a.maxScore, allowLate: a.allowLate,
        attachments: a.attachments.map((f) => ({ id: f.id, name: f.originalName, size: f.size, kind: f.kind, href: `/api/homework/file/a/${f.id}` })),
        lessonTitle: a.lesson?.title ?? null, materialTitle: a.material?.title ?? null, counts: r.counts,
        queue: r.queue.map((q) => ({ studentId: q.studentId, name: q.name, state: q.state, isLate: q.isLate, submittedAt: q.submittedAt?.toISOString() ?? null, score: q.score, revisionNo: q.revisionNo, overdue: q.overdue })),
      }}
    />
  );
}
