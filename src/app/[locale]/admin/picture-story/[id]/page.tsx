import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { ExerciseWizard } from "@/components/picture/ExerciseWizard";
import { db } from "@/lib/db";
import { Link } from "@/i18n/navigation";
import { aiConfigured } from "@/lib/picture-ai";
import { getExerciseAdmin } from "@/lib/picture-db";
import { requireUser } from "@/lib/session";

/** One exercise on one page: the sentences, the variants, the pictures and publishing. */
export default async function PictureExercisePage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN"]);
  requireCan(user, "picture:manage", locale);
  const [t, ex, groups] = await Promise.all([getTranslations("ps"), getExerciseAdmin(user, id), db.group.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true } })]);
  if (!ex) notFound();
  return (
    <div className="space-y-5">
      <PageHeader title={ex.title} subtitle={t(`status.${ex.status}` as never)} back={<Link href="/admin/picture-story" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("title")}</Link>} />
      <ExerciseWizard ex={ex} groups={groups} keys={aiConfigured()} />
    </div>
  );
}
