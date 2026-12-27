import { Images } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { Link } from "@/i18n/navigation";
import { availableExercises } from "@/lib/picture-db";
import { requireUser } from "@/lib/session";

/** The student's picture exercises: only those published to one of their groups. */
export default async function PictureStoryPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const [t, rows] = await Promise.all([getTranslations("ps"), availableExercises(user)]);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={t("title")} subtitle={t("play.subtitle")} />
      {rows.length === 0 ? <EmptyState title={t("play.emptyTitle")} text={t("play.emptyText")} /> : (
        <ul className="grid gap-4 sm:grid-cols-2" data-testid="pp-list">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/picture-story/${r.id}`} className="card flex h-full flex-col gap-2 p-5 transition-shadow hover:shadow-lift motion-reduce:transition-none" data-testid={`pp-ex-${r.id}`}>
                <Images className="h-6 w-6 text-primary" aria-hidden />
                <span className="font-display text-lg font-semibold">{r.title}</span>
                <span className="text-sm text-muted">{t("play.items", { n: r.items })}{r.best >= 0 && ` · ${t("play.best", { score: r.best, total: r.items })}`}{r.unfinished && ` · ${t("play.unfinished")}`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
