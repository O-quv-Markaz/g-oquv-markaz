import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { HomeworkView } from "@/components/homework/HomeworkView";
import { studentAssignment } from "@/lib/homework-db";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function HomeworkDetailPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const now = getNow();
  const r = await studentAssignment(user, id, now);
  if (!r) notFound(); // someone else's group, a draft or a wrong id: all look the same
  const a = r.assignment, s = r.submission;
  const ref = (kind: "a" | "s") => (f: { id: string; originalName: string; size: number; kind: string }) => ({ id: f.id, name: f.originalName, size: f.size, kind: f.kind, href: `/api/homework/file/${kind}/${f.id}` });
  return (
    <HomeworkView
      d={{
        id: a.id, title: a.title, description: a.description, groupName: a.group.name, teacherName: a.group.teacher?.fullName ?? null, dueAt: a.dueAt?.toISOString() ?? null,
        maxScore: a.maxScore, allowLate: a.allowLate, status: a.status, attachments: a.attachments.map(ref("a")),
        lesson: r.lesson ? { id: r.lesson.id, courseId: r.lesson.unit.courseId, title: r.lesson.title } : null, material: r.material,
        work: s ? { text: s.textAnswer, link: s.linkUrl, submittedAt: s.submittedAt.toISOString(), isLate: s.isLate, revisionNo: s.revisionNo, status: s.status, score: s.score, feedback: s.feedback, gradedAt: s.gradedAt?.toISOString() ?? null, files: s.attachments.map(ref("s")) } : null,
        canSend: r.canSend, blocked: r.blocked, wouldBeLate: r.wouldBeLate, now: now.toISOString(),
      }}
    />
  );
}
