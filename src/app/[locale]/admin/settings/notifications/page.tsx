import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { NotifySettingsForm } from "@/components/admin/NotifySettingsForm";
import { requireCan } from "@/components/admin/guard";
import { Link } from "@/i18n/navigation";
import { getNotifySettings } from "@/lib/notify-settings";
import { requireUser } from "@/lib/session";
import { botUsername, isSimulated } from "@/lib/telegram";

export default async function NotificationSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "settings:notifications", locale); // admin only
  const t = await getTranslations("tg.settings");
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <NotifySettingsForm initial={await getNotifySettings()} bot={{ simulated: isSimulated(), username: botUsername() }} />
    </>
  );
}
