import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { ResultView } from "@/components/games/ResultView";
import { Link } from "@/i18n/navigation";
import { competitionResult } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

export default async function StudentGameResult({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const c = await competitionResult(user, id);
  if (!c) notFound();
  const t = await getTranslations("games");
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title={c.title} subtitle={c.date.toISOString().slice(0, 10)} back={<Link href="/games" className="text-sm font-semibold text-primary">← {t("title")}</Link>} />
      <ResultView c={c} meId={user.id} />
    </div>
  );
}
