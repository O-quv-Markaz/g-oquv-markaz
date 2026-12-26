import { setRequestLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { ShellFrame } from "@/components/layout/ShellFrame";
import { requireUser } from "@/lib/session";

export default async function StudentLayout({ children, params }: { children: React.ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  // The survey is shown until it is completed.
  if (!user.onboardingCompletedAt) redirect({ href: "/onboarding", locale });
  return <ShellFrame user={user}>{children}</ShellFrame>;
}
