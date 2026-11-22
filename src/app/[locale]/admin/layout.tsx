import { setRequestLocale } from "next-intl/server";
import { ShellFrame } from "@/components/layout/ShellFrame";
import { VerifyBanner } from "@/components/telegram/VerifyBanner";
import { kickJobs } from "@/lib/jobs";
import { getNotifySettings } from "@/lib/notify-settings";
import { requireUser } from "@/lib/session";
import { botAvailable } from "@/lib/telegram";

export default async function AdminLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["ADMIN", "TEACHER"]);
  kickJobs();
  const unverified = !user.phoneVerifiedAt && (await getNotifySettings()).phoneVerification !== "OFF" && botAvailable();
  return <ShellFrame user={user}>{unverified && <VerifyBanner />}{children}</ShellFrame>;
}
