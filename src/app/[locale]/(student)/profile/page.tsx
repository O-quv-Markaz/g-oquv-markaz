import { setRequestLocale } from "next-intl/server";
import { ProfileView } from "@/components/profile/ProfileView";
import { TelegramSection } from "@/components/telegram/TelegramSection";
import { loadAnswers } from "@/lib/onboarding-db";
import { toProfileData } from "@/lib/profile-data";
import { requireUser } from "@/lib/session";

export default async function ProfilePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const user = await requireUser(["STUDENT"]);
  const answers = await loadAnswers(user.id);
  const cur = answers.currentLevel;
  const level = cur === "beginner" ? "A0" : typeof cur === "string" && cur !== "unknown" ? cur : "—";
  return <><ProfileView initial={toProfileData(user)} answers={answers} level={level} /><div className="mt-5"><TelegramSection user={user} studentId={user.id} prefsHref="/notifications/settings" /></div></>;
}
