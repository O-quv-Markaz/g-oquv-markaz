import { Play } from "lucide-react";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader, Section } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { AwardForm, CompetitionActions } from "@/components/games/CompetitionActions";
import { CompetitionForm } from "@/components/games/CompetitionForm";
import { MatchCreator } from "@/components/games/MatchCreator";
import { TeamBuilder } from "@/components/games/TeamBuilder";
import { Link } from "@/i18n/navigation";
import { getCompetition, listCategories, listPrizes, pickableGroups, pickableStudents } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

/** One competition: details, teams, games, prizes, finish. */
export default async function CompetitionPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const c = await getCompetition(user, id);
  if (!c) notFound();
  const t = await getTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const [groups, students, categories, prizes] = await Promise.all([pickableGroups(user), pickableStudents(user), listCategories(user), listPrizes(user)]);
  const finished = c.status === "FINISHED";
  const played = c.matches.some((m) => m.status === "FINISHED");
  const teamStudents = c.teams.flatMap((x) => x.members.map((m) => ({ id: m.student.id, name: m.student.fullName })));
  return (
    <div className="space-y-6">
      <PageHeader title={c.title} subtitle={`${c.date.toISOString().slice(0, 10)} · ${tf(`levels.${c.level}`)} · ${tf(`status.${c.status}`)}`}
        back={<Link href="/admin/games" className="text-sm font-semibold text-primary">← {t("title")}</Link>}
        actions={<CompetitionActions id={c.id} status={c.status} canFinish={played} />} />
      {!finished && <Section title={t("comp.details")}><CompetitionForm id={c.id} initial={{ title: c.title, date: c.date.toISOString().slice(0, 10), description: c.description, level: c.level }} /></Section>}
      <Section title={t("teams.title")}>
        <TeamBuilder competitionId={c.id} groups={groups} students={students} locked={finished || played}
          initial={c.teams.map((x) => ({ name: x.name, color: x.color, startScore: x.startScore, sourceGroupId: x.sourceGroupId, studentIds: x.members.map((m) => m.student.id) }))} />
      </Section>
      {!finished && c.teams.length >= 2 && (
        <Section title={t("new.title")}><MatchCreator competitionId={c.id} teams={c.teams.map((x) => ({ id: x.id, name: x.name }))} categories={categories.map((x) => ({ id: x.id, name: x.name }))} /></Section>
      )}
      {c.matches.length > 0 && (
        <Section title={t("games")}>
          <ul className="grid gap-3 sm:grid-cols-2" data-testid="game-matches">
            {c.matches.map((m) => (
              <li key={m.id} className="card flex items-center justify-between gap-3 p-4">
                <span className="font-display font-bold">{tf(`type.${m.type}`)} <span className="text-sm font-normal text-muted">· {tf(`matchStatus.${m.status}`)}</span></span>
                {m.status !== "FINISHED" && <Link href={`/admin/games/${c.id}/play/${m.id}` as never} className="inline-flex items-center gap-2 rounded-2xl bg-primary px-4 py-2 font-bold text-white" data-testid={`game-open-${m.id}`}><Play className="h-4 w-4" aria-hidden />{t("play.open")}</Link>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      {c.teams.length >= 2 && (
        <Section title={t("prizes.title")}>
          {c.awards.length > 0 && <ul className="mb-3 flex flex-wrap gap-2" data-testid="game-awards">{c.awards.map((a) => <li key={a.id} className="rounded-full bg-surface px-4 py-2 font-semibold shadow-soft">🎁 {a.prizeName} → {a.student?.fullName ?? c.teams.find((x) => x.id === a.teamId)?.name}</li>)}</ul>}
          <AwardForm competitionId={c.id} prizes={prizes.map((p) => p.name)} teams={c.teams.map((x) => ({ id: x.id, name: x.name }))} students={teamStudents} />
        </Section>
      )}
    </div>
  );
}
