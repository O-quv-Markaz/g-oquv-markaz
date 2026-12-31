import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { Ranking } from "@/components/games/Ranking";
import { ResultView } from "@/components/games/ResultView";
import { Link } from "@/i18n/navigation";
import { competitionResult, finishedCompetitions, studentRanking } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

export default async function RankingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const t = await getTranslations("games");
  const [rows, comps] = await Promise.all([studentRanking(user), finishedCompetitions(user)]);
  const last = comps[0] ? await competitionResult(user, comps[0].id) : null;
  return (
    <div className="space-y-6">
      <PageHeader title={t("nav.ranking")} subtitle={t("ranking.subtitle")} back={<Link href="/admin/games" className="text-sm font-semibold text-primary">← {t("title")}</Link>} />
      <Ranking rows={rows} />
      {last && <><h2 className="font-display text-xl font-bold">{t("result.last")}: {last.title}</h2><ResultView c={last} /></>}
    </div>
  );
}
