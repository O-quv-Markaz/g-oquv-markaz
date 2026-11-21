import { setRequestLocale } from "next-intl/server";
import { loadAnswers } from "@/lib/onboarding-db";
import { OnboardingPage } from "@/components/onboarding/OnboardingPage";
import { requireUser } from "@/lib/session";

export default async function Onboarding({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  return (
    <main className="relative overflow-x-clip">
      <OnboardingPage answers={await loadAnswers(user.id)} userName={user.fullName} />
    </main>
  );
}
