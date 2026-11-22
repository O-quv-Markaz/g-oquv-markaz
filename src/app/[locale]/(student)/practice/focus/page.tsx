import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { FocusTimer } from "@/components/practice/FocusTimer";
import { Link } from "@/i18n/navigation";
import { requireUser } from "@/lib/session";

export default async function FocusPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(["STUDENT"]);
  const t = await getTranslations("practice.focus");
  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} back={<Link href="/practice" className="text-sm font-semibold text-primary">← {t("backToHub")}</Link>} />
      <FocusTimer />
    </div>
  );
}
