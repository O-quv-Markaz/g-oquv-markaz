import { Gamepad2, Gift, ListChecks, Trophy } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { EmptyState, PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { CompetitionForm } from "@/components/games/CompetitionForm";
import { OfflineStatus } from "@/components/games/OfflineStatus";
import { Link } from "@/i18n/navigation";
import { listCompetitions } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

/** Sunday competitions: the list and a new competition. Admin and teachers only. */
export default async function GamesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const t = await getTranslations("games");
  const tf = t as unknown as (key: string) => string;
  const rows = await listCompetitions(user);
  const links = [["questions", ListChecks, t("nav.questions")], ["prizes", Gift, t("nav.prizes")], ["ranking", Trophy, t("nav.ranking")]] as const;
  return (
    <div className="space-y-6">
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="flex flex-wrap gap-2">
        {links.map(([href, Icon, label]) => <Link key={href} href={`/admin/games/${href}` as never} className="inline-flex items-center gap-2 rounded-2xl bg-surface px-4 py-2 font-semibold shadow-soft hover:shadow-lift" data-testid={`game-link-${href}`}><Icon className="h-4 w-4 text-primary" aria-hidden />{label}</Link>)}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <OfflineStatus locale={locale} prepare />
        {/* a plain link on purpose: a full page load, so the service worker can answer it without the internet */}
        <a href={`/${locale}/admin/games/offline`} className="inline-flex items-center gap-2 rounded-2xl bg-surface px-4 py-2 font-semibold shadow-soft hover:shadow-lift" data-testid="game-link-offline">{t("offline.open")}</a>
      </div>
      <section className="card p-5"><h2 className="mb-3 font-display text-lg font-bold">{t("comp.new")}</h2><CompetitionForm /></section>
      {rows.length === 0 ? <EmptyState title={t("comp.emptyTitle")} text={t("comp.emptyText")} /> : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="game-comp-list">
          {rows.map((c) => (
            <li key={c.id}>
              <Link href={`/admin/games/${c.id}` as never} className="card flex h-full flex-col gap-1 p-4 transition-shadow hover:shadow-lift" data-testid={`game-comp-${c.id}`}>
                <span className="flex items-center gap-2 font-display text-lg font-bold"><Gamepad2 className="h-5 w-5 text-primary" aria-hidden />{c.title}</span>
                <span className="text-sm text-muted">{c.date.toISOString().slice(0, 10)} · {tf(`levels.${c.level}`)}</span>
                <span className="text-sm">{tf(`status.${c.status}`)} · {t("comp.counts", { teams: c._count.teams, games: c._count.matches })}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
