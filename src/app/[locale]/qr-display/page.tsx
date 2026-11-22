import { setRequestLocale } from "next-intl/server";
import { requireCan } from "@/components/admin/guard";
import { QrDisplay } from "@/components/attendance/QrDisplay";
import { getCenterProfile } from "@/lib/center-profile";
import { requireUser } from "@/lib/session";

export default async function QrDisplayPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "qr:view", locale);
  return <QrDisplay brandName={(await getCenterProfile()).name} />;
}
