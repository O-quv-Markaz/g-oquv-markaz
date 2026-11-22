import { Clock, Flame, Layers } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ClayIcon, type ClayKind } from "@/components/ui/ClayIcon";
import { ComingSoon } from "@/components/ui/ComingSoon";
import { AnimatedNumber, Item, Stagger, TiltCard } from "@/components/ui/motion";
import { Link } from "@/i18n/navigation";
import { getNow } from "@/lib/now";
import { practiceStats } from "@/lib/practice";
import { requireUser } from "@/lib/session";

export default async function PracticeHub({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const [t, stats] = await Promise.all([getTranslations("practice.hub"), practiceStats(user, getNow())]);
  const cards: { key: string; href: string; kind: ClayKind }[] = [
    { key: "flashcards", href: "/practice/flashcards", kind: "vocab" },
    { key: "drills", href: "/practice/drills", kind: "grammar" },
    { key: "methods", href: "/practice/methods", kind: "reading" },
    { key: "shadowing", href: "/library?type=AUDIO", kind: "speaking" },
    { key: "focus", href: "/practice/focus", kind: "gem" },
  ];
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <Stagger className="space-y-6">
        <Item>
          <div className="grid gap-4 sm:grid-cols-3" data-testid="practice-stats">
            {[{ Icon: Layers, label: t("due"), value: stats.due, id: "due" }, { Icon: Flame, label: t("bestStreak"), value: stats.bestStreak, id: "streak" }, { Icon: Clock, label: t("minutesToday"), value: stats.minutesToday, id: "minutes" }].map(({ Icon, label, value, id }) => (
              <div key={id} className="card flex items-center gap-4 p-5"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-primary/10 text-primary"><Icon className="h-6 w-6" /></span>
                <div><p className="font-display text-3xl font-bold" data-testid={`stat-${id}`}><AnimatedNumber value={value} /></p><p className="text-sm text-muted">{label}</p></div></div>
            ))}
          </div>
        </Item>
        <Item>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" data-testid="practice-cards">
            {cards.map(({ key, href, kind }) => (
              <TiltCard key={key} className="card h-full">
                <Link href={href as never} data-testid={`card-${key}`} className="flex h-full flex-col gap-3 p-6">
                  <ClayIcon kind={kind} size={64} />
                  <h2 className="text-xl font-semibold">{t(`${key}.title`)}</h2>
                  <p className="flex-1 text-muted">{t(`${key}.text`)}</p>
                  <span className="font-display font-semibold text-primary">{t("open")} →</span>
                </Link>
              </TiltCard>
            ))}
            <div className="card flex h-full flex-col gap-3 p-6 opacity-90" data-testid="card-challenges"><ClayIcon kind="trophy" size={64} /><h2 className="text-xl font-semibold">{t("challenges.title")}</h2><p className="flex-1 text-muted">{t("challenges.text")}</p><ComingSoon /></div>
          </div>
        </Item>
        <Item>
          <div className="card p-6"><h2 className="mb-1 text-lg font-semibold">{t("soonTitle")}</h2>
            <ul className="mt-3 flex flex-wrap gap-2">{(["ai", "speaking", "grammar", "dictation", "games", "wotd", "badges", "reminders"] as const).map((k) => <li key={k} className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-sm font-semibold">{t(`soon.${k}`)} <ComingSoon className="!px-2 !py-0 !text-[10px]" /></li>)}</ul></div>
        </Item>
      </Stagger>
    </div>
  );
}
