import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { FlashcardPlayer, type DeckInfo } from "@/components/practice/FlashcardPlayer";
import { Link } from "@/i18n/navigation";
import { getNow } from "@/lib/now";
import { deckOverview } from "@/lib/practice";
import { requireUser } from "@/lib/session";

export default async function FlashcardsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ deck?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const [t, ov, sp] = await Promise.all([getTranslations("practice.fc"), deckOverview(user, await getLocale(), getNow()), searchParams]);
  const decks: DeckInfo[] = [
    { key: "all", title: "", ...ov.all },
    ...ov.courses.map((c) => ({ key: `course:${c.id}`, title: c.title, due: c.due, fresh: c.fresh, total: c.total, lessons: c.lessons.map((l) => ({ key: `lesson:${l.id}`, title: l.title, due: l.due, fresh: l.fresh, total: l.total })) })),
  ];
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/practice" className="text-sm font-semibold text-primary">← {t("backToHub")}</Link>} />
      <FlashcardPlayer decks={decks} initialDeck={sp.deck && /^(due|new|course:[\w-]{1,40}|lesson:[\w-]{1,40})$/.test(sp.deck) ? sp.deck : undefined} />
    </div>
  );
}
