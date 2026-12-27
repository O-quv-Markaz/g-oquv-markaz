import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { VerifyPhone } from "@/components/telegram/VerifyPhone";
import { homeForRole, type Role } from "@/lib/access";
import { getNotifySettings } from "@/lib/notify-settings";
import { requireUser } from "@/lib/session";
import { botAvailable, isSimulated } from "@/lib/telegram";

/** Registration step: verify the phone through the Telegram bot. OFF skips it, OPTIONAL can be skipped, REQUIRED cannot (unless no bot exists: nobody is locked out). */
export default async function VerifyPhonePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT", "TEACHER", "ADMIN", "PARENT"]);
  const s = await getNotifySettings();
  const next = user.role === "STUDENT" && !user.onboardingCompletedAt ? "/onboarding" : homeForRole(user.role as Role);
  if (s.phoneVerification === "OFF" || user.phoneVerifiedAt) redirect({ href: next, locale });
  return (
    <AuthShell caption="Telegram" mood="excited">
      <VerifyPhone next={next} required={s.phoneVerification === "REQUIRED"} available={botAvailable()} devHelper={isSimulated() && process.env.NODE_ENV !== "production"} />
    </AuthShell>
  );
}
