import { Gamepad2 } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { Ranking } from "@/components/games/Ranking";
import { Link } from "@/i18n/navigation";
import { finishedCompetitions, studentRanking } from "@/lib/game-db";
import { can } from "@/lib/permissions";
import { requireUser } from "@/lib/session";

/** Students see only results of finished competitions and the overall ranking: never questions or answers. */
export default async function StudentGamesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const t = await getTranslations("games");
  if (!can(user, "game:view")) return null;
  const [comps, rows] = await Promise.all([finishedCompetitions(user), studentRanking(user)]);
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title={t("title")} subtitle={t("student.subtitle")} />
      {comps.length === 0 ? <EmptyState title={t("student.emptyTitle")} text={t("student.emptyText")} /> : (
        <ul className="grid gap-3 sm:grid-cols-2" data-testid="game-student-list">
          {comps.map((c) => (
            <li key={c.id}>
              <Link href={`/games/${c.id}` as never} className="card flex h-full flex-col gap-1 p-4 transition-shadow hover:shadow-lift">
                <span className="flex items-center gap-2 font-display text-lg font-bold"><Gamepad2 className="h-5 w-5 text-primary" aria-hidden />{c.title}</span>
                <span className="text-sm text-muted">{c.date.toISOString().slice(0, 10)}</span>
                <span className="text-sm">🏆 {c.teams.filter((x) => x.isWinner).map((x) => x.name).join(", ") || "—"}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <h2 className="font-display text-xl font-bold">{t("nav.ranking")}</h2>
      <Ranking rows={rows} meId={user.id} />
    </div>
  );
}
