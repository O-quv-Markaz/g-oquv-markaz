import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { DrillPlayer } from "@/components/practice/DrillPlayer";
import { Link } from "@/i18n/navigation";
import { DRILL_MIN_WORDS } from "@/lib/practice-core";
import { visibleWords } from "@/lib/practice";
import { requireUser } from "@/lib/session";

export default async function DrillsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const [t, words] = await Promise.all([getTranslations("practice.drill"), visibleWords(user, await getLocale())]);
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/practice" className="text-sm font-semibold text-primary">← {t("backToHub")}</Link>} />
      <DrillPlayer enoughWords={words.length >= DRILL_MIN_WORDS} />
    </div>
  );
}
