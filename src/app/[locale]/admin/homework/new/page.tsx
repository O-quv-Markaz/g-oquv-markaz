import { setRequestLocale } from "next-intl/server";
import { AssignmentEditor } from "@/components/homework/AssignmentEditor";
import { homeworkFormOptions } from "@/lib/homework-db";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";
import { notFound } from "next/navigation";

export default async function NewHomeworkPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ groupId?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  if (!can(user, "homework:create")) notFound();
  const sp = await searchParams;
  const o = await homeworkFormOptions(user);
  const groupId = o.groups.some((g) => g.id === sp.groupId) ? (sp.groupId as string) : o.groups.length === 1 ? (o.groups[0]?.id ?? "") : "";
  return <AssignmentEditor initial={{ title: "", description: "", groupId, lessonId: "", materialId: "", dueAtLocal: "", maxScore: 100, allowLate: true, attachments: [], groupLocked: false }} groups={o.groups} lessons={o.lessons} materials={o.materials} />;
}
