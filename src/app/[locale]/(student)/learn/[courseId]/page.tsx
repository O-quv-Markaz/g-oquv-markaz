import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/admin/common";
import { MaterialCover } from "@/components/learning/bits";
import { Button } from "@/components/ui/Button";
import { ProgressRing } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { studentCourse } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";

export default async function CoursePage({ params }: { params: Promise<{ locale: string; courseId: string }> }) {
  const { locale, courseId } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const c = await studentCourse(user, courseId);
  if (!c) notFound();
  const t = await getTranslations("lrn.learn");
  const tl = await getTranslations("lrn.lang");
  const tm = await getTranslations("lrn");
  return (
    <div className="space-y-5" data-testid="course-page">
      <Link href="/learn" className="inline-flex items-center gap-2 font-display font-semibold text-primary"><ArrowLeft className="h-4 w-4" />{t("all")}</Link>
      <div className="card overflow-hidden">
        <div className="grid sm:grid-cols-[220px_1fr]">
          <div className="h-40 sm:h-full"><MaterialCover type="PDF" coverPath={c.course.coverPath} size={96} /></div>
          <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
            <div className="min-w-0 max-w-xl"><h1 className="text-3xl font-bold">{c.course.title}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-muted">{c.course.level && <span data-grow className="rounded-lg bg-primary/15 px-2 py-0.5 font-display text-sm font-bold text-primary">{c.course.level}</span>}{tl(c.course.language as never)} · {t("lessonsDone", { done: c.done, total: c.total })}</p>
              {c.course.description && <p className="mt-2 text-muted">{c.course.description}</p>}
              {c.nextLessonId ? <Link href={`/learn/${courseId}/${c.nextLessonId}`} className="mt-4 inline-block"><Button type="button" data-testid="course-continue">{c.done > 0 ? t("continue") : t("start")}</Button></Link> : c.total > 0 && <p className="mt-3 font-display font-semibold text-[#058a68] dark:text-mint">{t("courseDone")}</p>}
            </div>
            <ProgressRing value={c.percent} size={104} stroke={12} color="rgb(var(--mint))"><span className="font-display text-2xl font-bold" data-testid="course-percent">{c.percent}%</span></ProgressRing>
          </div>
        </div>
      </div>
      {c.units.length === 0 ? <EmptyState compact title={t("noLessons")} /> : (
        <div className="space-y-3">
          {c.units.map((u, i) => (
            <details key={u.id} open={i === 0 || u.lessons.some((l) => l.id === c.nextLessonId)} className="card group p-0" data-testid="unit">
              <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-5 py-4 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0"><span className="block text-sm font-semibold text-muted">{t("unitN", { n: i + 1 })}</span><span className="block font-display text-xl font-bold">{u.title}</span></span>
                <span className="text-sm font-semibold text-muted">{t("lessonsDone", { done: u.lessons.filter((l) => l.done).length, total: u.lessons.length })}</span>
              </summary>
              <ul className="divide-y divide-line/70 border-t border-line/70">
                {u.lessons.map((l) => (
                  <li key={l.id}><Link href={`/learn/${courseId}/${l.id}`} data-testid="lesson-link" className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-primary/5">
                    {l.done ? <CheckCircle2 className="h-6 w-6 shrink-0 text-mint" aria-label={t("completed")} /> : <Circle className="h-6 w-6 shrink-0 text-line" aria-hidden />}
                    <span className="min-w-0 flex-1 truncate font-display font-semibold">{l.title}</span><span className="shrink-0 text-sm text-muted">{tm("min", { n: l.estimatedMinutes })}</span>
                  </Link></li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
