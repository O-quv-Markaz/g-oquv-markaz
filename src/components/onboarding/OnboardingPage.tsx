"use client";

import { useRouter } from "@/i18n/navigation";
import type { Answers } from "@/lib/onboarding";
import { OnboardingWizard } from "./OnboardingWizard";

export function OnboardingPage({ answers, userName }: { answers: Answers; userName: string }) {
  const router = useRouter();
  return <OnboardingWizard initialAnswers={answers} userName={userName} onToDashboard={() => { router.replace("/dashboard"); router.refresh(); }} />;
}
