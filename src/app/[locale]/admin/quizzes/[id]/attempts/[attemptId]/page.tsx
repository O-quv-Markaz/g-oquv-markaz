import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { AttemptReview } from "@/components/quiz/AttemptReview";
import { Link } from "@/i18n/navigation";
import { attemptDetail } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";

export default async function AttemptPage({ params }: { params: Promise<{ locale: string; id: string; attemptId: string }> }) {
  const { locale, id, attemptId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const [t, a] = await Promise.all([getTranslations("quiz.res"), attemptDetail(user, attemptId)]); // authorizes inside
  if (!a || a.quizId !== id) notFound();
  return (
    <>
      <PageHeader title={t("detailTitle", { name: a.student })} subtitle={t("detailSub", { no: a.no, score: a.score, max: a.maxScore, percent: a.percent })} back={<Link href={`/admin/quizzes/${id}/results` as never} className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <AttemptReview rows={a.rows} />
    </>
  );
}
