import { notFound } from "next/navigation";
import { setRequestLocale } from "next-intl/server";
import { AssignmentEditor } from "@/components/homework/AssignmentEditor";
import { assignmentForStaff, homeworkFormOptions } from "@/lib/homework-db";
import { can } from "@/lib/permissions";
import { getNow } from "@/lib/now";
import { toTashkentLocal } from "@/lib/quiz-core";
import { requireUser } from "@/lib/session";

export default async function EditHomeworkPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const r = await assignmentForStaff(user, id, getNow());
  if (!r || !can(user, "homework:manage", { teacherId: r.assignment.group.teacherId })) notFound();
  const a = r.assignment;
  const o = await homeworkFormOptions(user);
  // the current group stays selectable even if it is archived or (for an admin edit) belongs to someone else
  const groups = o.groups.some((g) => g.id === a.groupId) ? o.groups : [...o.groups, { id: a.groupId, name: a.group.name }];
  return (
    <AssignmentEditor
      initial={{ id: a.id, title: a.title, description: a.description, groupId: a.groupId, lessonId: a.lessonId ?? "", materialId: a.materialId ?? "", dueAtLocal: toTashkentLocal(a.dueAt), maxScore: a.maxScore, allowLate: a.allowLate, status: a.status,
        attachments: a.attachments.map((f) => ({ id: f.id, name: f.originalName, size: f.size })), groupLocked: a.status !== "DRAFT" || r.counts.submitted > 0 }}
      groups={groups} lessons={o.lessons} materials={o.materials}
    />
  );
}
