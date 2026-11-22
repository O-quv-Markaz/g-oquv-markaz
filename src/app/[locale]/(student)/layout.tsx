import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { ShellFrame } from "@/components/layout/ShellFrame";
import { VerifyBanner } from "@/components/telegram/VerifyBanner";
import { kickJobs } from "@/lib/jobs";
import { getNotifySettings } from "@/lib/notify-settings";
import { requireUser } from "@/lib/session";
import { botAvailable } from "@/lib/telegram";

export default async function StudentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  // The survey is shown until it is completed.
  if (!user.onboardingCompletedAt) redirect({ href: "/onboarding", locale });
  const mode = (await getNotifySettings()).phoneVerification;
  const unverified = !user.phoneVerifiedAt && mode !== "OFF" && botAvailable(); // a missing bot never locks anybody out
  if (unverified && mode === "REQUIRED") redirect({ href: "/verify-phone", locale });
  kickJobs(); // lazy scheduler: warnings and the Telegram outbox (once a minute at most)
  return <ShellFrame user={user}>{unverified && <VerifyBanner />}{children}</ShellFrame>;
}
