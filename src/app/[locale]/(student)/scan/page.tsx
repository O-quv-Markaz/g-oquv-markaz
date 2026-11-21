import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/admin/common";
import { QrScanner } from "@/components/attendance/QrScanner";
import { requireUser } from "@/lib/session";

export default async function ScanPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  await requireUser(["STUDENT"]);
  const t = await getTranslations("att.scan");
  return (<><PageHeader title={t("title")} /><QrScanner /></>);
}
