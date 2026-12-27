import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { HomeworkView } from "@/components/homework/HomeworkView";
import { getNow } from "@/lib/now";
import { childFor } from "@/lib/parent-db";
import { childHomeworkDetail } from "@/lib/parent-views";
import { requireUser } from "@/lib/session";

/** A child's task, read-only: description, the teacher's files, the child's work and the grade. No form, no way to send anything. */
export default async function ChildHomeworkPage({ params }: { params: Promise<{ locale: string; childId: string; id: string }> }) {
  const { locale, childId, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["PARENT"]);
  if (!(await childFor(user, childId))) notFound();
  const now = getNow();
  const r = await childHomeworkDetail(childId, id, now);
  if (!r) notFound();
  const a = r.assignment, s = r.submission;
  const ref = (kind: "a" | "s") => (f: { id: string; originalName: string; size: number; kind: string }) => ({ id: f.id, name: f.originalName, size: f.size, kind: f.kind, href: `/api/homework/file/${kind}/${f.id}` });
  return (
    <HomeworkView readOnly backHref={`/parent/${childId}?tab=homework`}
      d={{
        id: a.id, title: a.title, description: a.description, groupName: a.group.name, teacherName: a.group.teacher?.fullName ?? null, dueAt: a.dueAt?.toISOString() ?? null,
        maxScore: a.maxScore, allowLate: a.allowLate, status: a.status, attachments: a.attachments.map(ref("a")), lesson: null, material: null,
        work: s ? { text: s.textAnswer, link: s.linkUrl, submittedAt: s.submittedAt.toISOString(), isLate: s.isLate, revisionNo: s.revisionNo, status: s.status, score: s.score, feedback: s.feedback, gradedAt: s.gradedAt?.toISOString() ?? null, files: s.attachments.map(ref("s")) } : null,
        canSend: false, blocked: null, wouldBeLate: false, now: now.toISOString(),
      }}
    />
  );
}
