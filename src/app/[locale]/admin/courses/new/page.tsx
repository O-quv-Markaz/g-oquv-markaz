import { getTranslations, setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { PageHeader } from "@/components/admin/common";
import { CourseForm, EMPTY_COURSE } from "@/components/learning/CourseForm";
import { Link } from "@/i18n/navigation";
import { assignableGroups } from "@/lib/content-access";
import { requireUser } from "@/lib/session";

export default async function NewCourse({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "content:create", locale);
  const t = await getTranslations("lrn.crs");
  return (<><PageHeader title={t("add")} back={<Link href="/admin/courses" className="mb-2 inline-block font-display font-semibold text-primary">← {t("title")}</Link>} /><CourseForm initial={EMPTY_COURSE} groups={await assignableGroups(user)} isAdmin={user.role === "ADMIN"} /></>);
}
