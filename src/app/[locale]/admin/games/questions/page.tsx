import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { QuestionBank } from "@/components/games/QuestionBank";
import { Link } from "@/i18n/navigation";
import { gameBooks, listCategories, listQuestions } from "@/lib/game-db";
import { isLevel } from "@/lib/game-core";
import { requireUser } from "@/lib/session";

export default async function QuestionsPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ level?: string; cat?: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const sp = await searchParams;
  const level = isLevel(sp.level) ? sp.level : undefined;
  const t = await getTranslations("games");
  const [questions, categories, books] = await Promise.all([listQuestions(user, { level, categoryId: sp.cat }), listCategories(user), gameBooks(user)]);
  return (
    <div className="space-y-6">
      <PageHeader title={t("nav.questions")} subtitle={t("bank.subtitle")} back={<Link href="/admin/games" className="text-sm font-semibold text-primary">← {t("title")}</Link>} />
      <QuestionBank questions={questions} categories={categories.map((c) => ({ id: c.id, name: c.name }))} books={books} level={level} categoryId={sp.cat} />
    </div>
  );
}
