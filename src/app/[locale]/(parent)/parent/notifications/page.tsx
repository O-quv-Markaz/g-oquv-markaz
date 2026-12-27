import { setRequestLocale } from "next-intl/server";
import { NotificationsPage } from "@/components/notifications/NotificationsPage";
import { requireUser } from "@/lib/session";

export default async function Page({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <NotificationsPage user={await requireUser(["PARENT"])} hrefPrefix="" settingsHref="/parent/notifications/settings" />;
}
