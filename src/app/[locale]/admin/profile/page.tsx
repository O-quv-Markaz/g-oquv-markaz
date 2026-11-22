import { setRequestLocale } from "next-intl/server";
import { ProfileView } from "@/components/profile/ProfileView";
import { TelegramSection } from "@/components/telegram/TelegramSection";
import { toProfileData } from "@/lib/profile-data";
import { requireUser } from "@/lib/session";

export default async function AdminProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  return <><ProfileView initial={toProfileData(user)} /><div className="mt-5"><TelegramSection user={user} prefsHref="/admin/notifications/settings" /></div></>;
}
