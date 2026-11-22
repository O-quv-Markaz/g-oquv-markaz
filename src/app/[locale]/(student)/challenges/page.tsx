import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { DuelsTab } from "@/components/challenges/DuelsTab";
import { TestsTab } from "@/components/challenges/TestsTab";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { Link } from "@/i18n/navigation";
import { duelSettings, listDuels } from "@/lib/duel-db";
import { getNow } from "@/lib/now";
import { studentQuizzes } from "@/lib/quiz-db";
import { requireUser } from "@/lib/session";
import { cn } from "@/lib/utils";

export default async function ChallengesPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const tab = (await searchParams).tab === "tests" ? "tests" : "duels";
  const now = getNow();
  const [t, settings] = await Promise.all([getTranslations("chl"), duelSettings()]);
  const [lists, tests] = await Promise.all([tab === "duels" ? listDuels(user, now) : null, tab === "tests" ? studentQuizzes(user, now) : null]);
  const cls = (on: boolean) => cn("rounded-2xl px-5 py-2.5 font-display font-semibold transition-colors", on ? "bg-primary text-white shadow-clay" : "bg-surface text-muted hover:text-ink");
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <div className="mb-5 flex flex-wrap items-center gap-2" role="tablist">
        <Link role="tab" aria-selected={tab === "duels"} href="/challenges?tab=duels" className={cls(tab === "duels")} data-testid="tab-duels">{t("tabDuels")}</Link>
        <Link role="tab" aria-selected={tab === "tests"} href="/challenges?tab=tests" className={cls(tab === "tests")} data-testid="tab-tests">{t("tabTests")}</Link>
        <span className="ml-auto flex items-center gap-2 text-sm text-muted">{t("live")} <ComingSoon /></span>
      </div>
      {tab === "duels" && lists && <DuelsTab lists={lists as never} enabled={settings.duelsEnabled} />}
      {tab === "tests" && tests && <TestsTab rows={tests} />}
    </div>
  );
}
