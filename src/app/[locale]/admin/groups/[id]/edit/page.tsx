import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { GroupForm } from "@/components/admin/GroupForm";
import { redirect } from "@/i18n/navigation";
import { groupToFormValues } from "@/lib/group-form";
import { getGroup, teacherOptions } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function EditGroup({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const g = await getGroup(id);
  if (!g) notFound();
  requireCan(user, "group:update", locale, { teacherId: g.teacherId });
  if (g.status === "ARCHIVED") redirect({ href: `/admin/groups/${id}`, locale });
  const t = await getTranslations("admin.groupForm");
  const teachers = user.role === "ADMIN" ? await teacherOptions() : [];
  // keep the current teacher selectable even if they were deactivated since
  if (g.teacher && !teachers.some((x) => x.id === g.teacher!.id) && user.role === "ADMIN") teachers.push({ id: g.teacher.id, fullName: g.teacher.fullName, avatarUrl: g.teacher.avatarUrl });
  return (
    <>
      <PageHeader title={t("editTitle")} subtitle={g.name} />
      <GroupForm groupId={id} initial={groupToFormValues(g)} teachers={teachers} role={user.role as "ADMIN" | "TEACHER"} selfName={user.fullName} activeCount={g.activeCount} />
    </>
  );
}
