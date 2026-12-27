import { ArrowLeft } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/admin/common";
import { PicturePlayer, PictureResult } from "@/components/picture/PicturePlayer";
import { Link } from "@/i18n/navigation";
import { getNow } from "@/lib/now";
import { playView } from "@/lib/picture-db";
import { requireUser } from "@/lib/session";
import { db } from "@/lib/db";

export default async function PictureExercisePlayPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const view = await playView(user, id, getNow());
  if (!view.ok) notFound(); // not published to this student's groups: no hint that it exists
  const [t, ex] = await Promise.all([getTranslations("ps"), db.pictureExercise.findUnique({ where: { id }, select: { title: true } })]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={ex?.title ?? t("title")} back={<Link href="/picture-story" className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("title")}</Link>} />
      {view.finished
        ? <PictureResult exerciseId={id} score={view.score} total={view.total} results={view.results} />
        : <PicturePlayer key={view.current.itemId} attemptId={view.attemptId} total={view.total} current={view.current} />}
    </div>
  );
}
