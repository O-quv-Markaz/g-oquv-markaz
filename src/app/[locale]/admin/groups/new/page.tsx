import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { GroupForm } from "@/components/admin/GroupForm";
import { defaultGroupValues } from "@/lib/group-form";
import { teacherOptions } from "@/lib/queries";
import { requireUser } from "@/lib/session";

export default async function NewGroup({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "group:create", locale);
  const t = await getTranslations("admin.groupForm");
  const teachers = user.role === "ADMIN" ? await teacherOptions() : [];
  return (
    <>
      <PageHeader title={t("createTitle")} />
      <GroupForm initial={defaultGroupValues()} teachers={teachers} role={user.role as "ADMIN" | "TEACHER"} selfName={user.fullName} />
    </>
  );
}
