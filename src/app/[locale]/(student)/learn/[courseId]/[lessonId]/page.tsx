import { ArrowLeft, Clock } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { LessonBlocksView, StudyTracker } from "@/components/learning/bits";
import { LessonFooter } from "@/components/learning/LessonFooter";
import { Link } from "@/i18n/navigation";
import { studentLesson } from "@/lib/learn-views";
import { getNow } from "@/lib/now";
import { requireUser } from "@/lib/session";

export default async function LessonPage({ params }: { params: Promise<{ locale: string; courseId: string; lessonId: string }> }) {
  const { locale, courseId, lessonId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const d = await studentLesson(user, lessonId, getNow());
  if (!d || d.lesson.unit.courseId !== courseId) notFound();
  const t = await getTranslations("lrn.learn");
  const l = d.lesson;
  return (
    <article className="mx-auto max-w-3xl" data-testid="lesson-page">
      <StudyTracker kind="lesson" id={l.id} />
      <Link href={`/learn/${courseId}`} className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{l.unit.course.title}</Link>
      <header className="mb-6 mt-3">
        <p className="text-sm font-semibold text-muted">{l.unit.title} · {t("lessonOf", { n: d.position, total: d.count })}</p>
        <h1 className="mt-1 text-balance text-3xl font-bold sm:text-4xl" data-testid="lesson-title">{l.title}</h1>
        <p className="mt-2 flex items-center gap-2 text-muted"><Clock className="h-4 w-4" />{t("estimated", { n: l.estimatedMinutes })}</p>
      </header>
      <LessonBlocksView blocks={d.blocks.blocks} vocabulary={l.vocabulary.map((v) => ({ word: v.word, translationUz: v.translationUz, translationRu: v.translationRu, example: v.example }))} materials={d.materials} />
      <LessonFooter lessonId={l.id} courseId={courseId} completed={!!d.progress?.completed} prev={d.prev?.id ?? null} next={d.next?.id ?? null} />
    </article>
  );
}
