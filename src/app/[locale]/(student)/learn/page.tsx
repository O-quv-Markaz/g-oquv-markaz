import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { ClayIcon } from "@/components/ui/ClayIcon";
import { ProgressRing, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { studentCourses } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";
import { MaterialCover } from "@/components/learning/bits";

export default async function LearnPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const t = await getTranslations("lrn.learn");
  const tl = await getTranslations("lrn.lang");
  const courses = await studentCourses(user);
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      {courses.length === 0 ? <EmptyState title={t("emptyTitle")} text={t("emptyText")} mood="happy" /> : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="course-grid">
          {courses.map((c) => (
            <li key={c.id}>
              <Link href={`/learn/${c.id}`} className="block h-full" data-testid="course-card">
                <TiltCard className="card flex h-full flex-col overflow-hidden">
                  <div className="h-36"><MaterialCover type="PDF" coverPath={c.coverPath} size={84} /></div>
                  <div className="flex flex-1 flex-col gap-3 p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><h2 className="text-xl font-bold leading-snug">{c.title}</h2><p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted">{c.level && <span data-grow className="rounded-lg bg-primary/15 px-2 py-0.5 font-display text-sm font-bold text-primary">{c.level}</span>}{tl(c.language as never)}</p></div>
                      <ProgressRing value={c.percent} size={64} stroke={9} color="rgb(var(--mint))"><span className="font-display text-sm font-bold">{c.percent}%</span></ProgressRing>
                    </div>
                    {c.description && <p className="line-clamp-2 text-muted">{c.description}</p>}
                    <p className="mt-auto flex items-center gap-2 text-sm font-semibold text-muted"><ClayIcon kind="reading" size={26} />{t("lessonsDone", { done: c.done, total: c.lessons })}</p>
                  </div>
                </TiltCard>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
