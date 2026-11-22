import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { HolidaysView } from "@/components/holidays/HolidaysView";
import { Link } from "@/i18n/navigation";
import { listHolidays } from "@/lib/holiday-db";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";
import { requireUser } from "@/lib/session";

export default async function HolidaysPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "holiday:manage", locale); // admin only
  const [t, rows] = await Promise.all([getTranslations("hol"), listHolidays()]);
  return (
    <>
      <PageHeader title={t("pageTitle")} subtitle={t("pageSubtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <HolidaysView holidays={rows} today={localDateKey(getNow())} />
    </>
  );
}
