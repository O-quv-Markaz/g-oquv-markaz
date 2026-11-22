import { setRequestLocale } from "next-intl/server";
import { PaySettingsForm } from "@/components/admin/PaySettingsForm";
import { requireCan } from "@/components/admin/guard";
import { getPaySettings } from "@/lib/pay-settings";
import { requireUser } from "@/lib/session";

export default async function PaymentSettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  requireCan(user, "settings:payments", locale);
  return <PaySettingsForm initial={await getPaySettings()} />;
}
