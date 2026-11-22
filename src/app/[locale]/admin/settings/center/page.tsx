import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { requireCan } from "@/components/admin/guard";
import { CenterForm } from "@/components/center/CenterForm";
import { brand } from "@/config/brand";
import { getCenterForm } from "@/lib/center-profile";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/session";

export default async function CenterSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "center:manage", locale); // admin only
  const [t, form] = await Promise.all([getTranslations("ctr"), getCenterForm()]);
  const { logoUrl, ...initial } = form;
  return (
    <>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/admin/settings" className="text-sm font-semibold text-primary">← {t("back")}</Link>} />
      <CenterForm initial={initial} logoUrl={logoUrl} fallbackName={brand.name} />
    </>
  );
}
