import { Plus } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { MaterialCover } from "@/components/learning/bits";
import { Button } from "@/components/ui/Button";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { ProgressBar, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { staffCourses } from "@/lib/learn-views";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { PUBLISHED: "bg-mint/20 text-[#058a68] dark:text-mint", DRAFT: "bg-sun/30 text-[#8a6100] dark:text-sun", ARCHIVED: "bg-line text-muted" };

export default async function CoursesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  const [t, tl, rows] = await Promise.all([getTranslations("lrn.crs"), getTranslations("lrn"), staffCourses(user)]);
  const add = <Link href="/admin/courses/new" data-testid="add-course"><Button type="button"><Plus className="h-5 w-5" />{t("add")}</Button></Link>;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} actions={add} />
      {rows.length === 0 ? <EmptyState title={t("empty")} text={t("emptyText")} action={add} mood="happy" /> : (
        <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" data-testid="courses-grid">
          {rows.map((c) => {
            const mine = user.role === "ADMIN" || c.createdById === user.id;
            const card = (
              <TiltCard className="card flex h-full flex-col overflow-hidden">
                <div className="h-28"><MaterialCover type="PDF" coverPath={c.coverPath} size={64} /></div>
                <div className="flex flex-1 flex-col gap-2 p-4">
                  <div className="flex items-start justify-between gap-2"><h2 className="line-clamp-2 text-lg font-bold leading-snug">{c.title}</h2><span data-grow className={cn("shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold", tone[c.status])}>{tl(`st.${c.status}` as never)}</span></div>
                  <p className="text-sm text-muted">{c.level ? `${c.level} · ` : ""}{tl(`lang.${c.language}` as never)} · {t("lessonsN", { published: c.published, total: c.lessons })}</p>
                  <p className="truncate text-sm text-muted">{c.visibility === "ALL" ? t("groupsAll") : c.groups.map((g) => g.name).join(", ") || tl("mat.form.none")}</p>
                  {c.status === "PUBLISHED" && <div className="mt-auto pt-1"><div className="mb-1 flex justify-between text-xs font-bold text-muted"><span>{t("studentsN", { n: c.students })}</span><span>{t("progress", { n: c.percent })}</span></div><ProgressBar value={c.percent} color="rgb(var(--mint))" /></div>}
                  {!mine && <p className="text-xs text-muted">{t("by", { name: c.createdBy })}</p>}
                </div>
              </TiltCard>
            );
            return <li key={c.id}>{mine ? <Link href={`/admin/courses/${c.id}`} className="block h-full" data-testid="course-row">{card}</Link> : <div data-testid="course-row">{card}</div>}</li>;
          })}
        </ul>
      )}
      <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-muted">{(["homework", "comments"] as const).map((k) => <span key={k} aria-disabled className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 shadow-soft">{(tl as (k: string) => string)(`crs.soon.${k}`)}<ComingSoon /></span>)}</div>
    </>
  );
}
