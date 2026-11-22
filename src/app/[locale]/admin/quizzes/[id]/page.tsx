import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { QuizBuilder, type BuilderQuiz } from "@/components/quiz/QuizBuilder";
import { Button } from "@/components/ui/Button";
import { assignableGroups } from "@/lib/content-access";
import { db } from "@/lib/db";
import { Link } from "@/i18n/navigation";
import { parseQuestion, toTashkentLocal } from "@/lib/quiz-core";
import { quizForEditor } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";

export default async function QuizEditPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const q = await quizForEditor(user, id); // authorizes: admin, or the teacher who created it
  if (!q) notFound();
  const [t, groups, lessons, audios] = await Promise.all([
    getTranslations("quiz.b"), assignableGroups(user),
    db.lesson.findMany({ where: user.role === "ADMIN" ? {} : { OR: [{ status: "PUBLISHED" }, { unit: { course: { createdById: user.id } } }] }, select: { id: true, title: true, unit: { select: { course: { select: { title: true } } } } }, orderBy: { updatedAt: "desc" }, take: 300 }),
    db.material.findMany({ where: { type: "AUDIO", status: { not: "ARCHIVED" }, ...(user.role === "ADMIN" ? {} : { OR: [{ status: "PUBLISHED" }, { createdById: user.id }] }) }, select: { id: true, title: true }, orderBy: { title: "asc" }, take: 300 }),
  ]);
  const initial: BuilderQuiz = {
    id: q.id, title: q.title, description: q.description, level: q.level, skill: q.skill, language: q.language, status: q.status, timeLimitMinutes: q.timeLimitMinutes, passMarkPercent: q.passMarkPercent, attemptsAllowed: q.attemptsAllowed,
    shuffleQuestions: q.shuffleQuestions, shuffleOptions: q.shuffleOptions, showAnswers: q.showAnswers, opensAt: toTashkentLocal(q.opensAt), closesAt: toTashkentLocal(q.closesAt), lessonId: q.lessonId, groupIds: q.assignments.map((a) => a.groupId),
    questions: q.questions.map(parseQuestion).map(({ id, type, prompt, options, correct, acceptedAnswers, explanation, points, audioMaterialId, shareInChallenges }) => ({ id, type, prompt, options, correct, acceptedAnswers, explanation, points, audioMaterialId, shareInChallenges })),
  };
  return (
    <>
      <PageHeader title={t("pageTitle")} subtitle={q.title} back={<Link href="/admin/quizzes" className="text-sm font-semibold text-primary">← {t("back")}</Link>}
        actions={<Link href={`/admin/quizzes/${q.id}/results` as never}><Button type="button" variant="ghost" data-testid="open-results">{t("results")}</Button></Link>} />
      <QuizBuilder initial={initial} groups={groups.map((g) => ({ id: g.id, name: g.name }))} lessons={lessons.map((l) => ({ id: l.id, title: l.title, course: l.unit.course.title }))} audios={audios} isAdmin={user.role === "ADMIN"} />
    </>
  );
}
