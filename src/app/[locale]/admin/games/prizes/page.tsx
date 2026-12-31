import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { PrizeManager } from "@/components/games/PrizeManager";
import { Link } from "@/i18n/navigation";
import { listPrizes } from "@/lib/game-db";
import { requireUser } from "@/lib/session";

export default async function PrizesPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "game:manage", locale);
  const t = await getTranslations("games");
  return (
    <div className="space-y-6">
      <PageHeader title={t("nav.prizes")} subtitle={t("prizes.subtitle")} back={<Link href="/admin/games" className="text-sm font-semibold text-primary">← {t("title")}</Link>} />
      <PrizeManager prizes={await listPrizes(user)} />
    </div>
  );
}
