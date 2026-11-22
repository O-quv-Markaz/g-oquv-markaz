import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { CourseBuilder } from "@/components/learning/CourseBuilder";
import { CourseForm } from "@/components/learning/CourseForm";
import { Link } from "@/i18n/navigation";
import { assignableGroups } from "@/lib/content-access";
import { courseBuilder } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";

export default async function CourseBuilderPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const c = await courseBuilder(id);
  if (!c) notFound();
  requireCan(user, "content:edit", locale, { createdById: c.createdById });
  const t = await getTranslations("lrn.crs");
  return (
    <div className="space-y-5" data-testid="course-builder-page">
      <Link href="/admin/courses" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("title")}</Link>
      <PageHeader title={c.title} />
      <CourseForm isAdmin={user.role === "ADMIN"} groups={await assignableGroups(user)} initial={{ id: c.id, title: c.title, description: c.description, level: c.level, language: c.language, coverPath: c.coverPath, visibility: c.visibility, groupIds: c.groups.map((g) => g.groupId), status: c.status }} />
      <CourseBuilder courseId={c.id} units={c.units.map((u) => ({ id: u.id, title: u.title, lessons: u.lessons.map((l) => ({ id: l.id, title: l.title, status: l.status, estimatedMinutes: l.estimatedMinutes })) }))} />
    </div>
  );
}
