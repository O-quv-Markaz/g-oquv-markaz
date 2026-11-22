import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ResultsView } from "@/components/quiz/ResultsView";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { quizResults } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";

export default async function ResultsPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const [t, r] = await Promise.all([getTranslations("quiz.res"), quizResults(user, id)]); // authorizes inside
  if (!r) notFound();
  return (
    <>
      <PageHeader title={t("title")} subtitle={r.quiz.title} back={<Link href="/admin/quizzes" className="text-sm font-semibold text-primary">← {t("back")}</Link>}
        actions={<span className="flex items-center gap-2 text-sm text-muted">{t("export")} <ComingSoon /></span>} />
      <ResultsView quizId={id} attempts={r.attempts} accuracy={r.accuracy} average={r.average} passRate={r.passRate} passMark={r.quiz.passMarkPercent} />
    </>
  );
}
