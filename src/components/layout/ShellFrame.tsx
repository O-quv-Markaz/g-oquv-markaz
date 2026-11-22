import { learningStreak } from "@/lib/learn-views";
import { getNow } from "@/lib/now";
import { loadAnswers } from "@/lib/onboarding-db";
import type { CurrentUser } from "@/lib/session";
import { DashboardShell, type ShellUser } from "./DashboardShell";

/** Server wrapper: builds the shell user from the DB row (never includes the password hash). */
export async function ShellFrame({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  let level = "—";
  let streak = user.streakDays;
  if (user.role === "STUDENT") {
    const a = await loadAnswers(user.id);
    const cur = a.currentLevel;
    streak = await learningStreak(user.id, getNow()); // study streak: 5 minutes or a completed lesson per day
    level = cur === "beginner" ? "A0" : typeof cur === "string" && cur !== "unknown" ? cur : "—";
  }
  const shell: ShellUser = {
    name: user.fullName, avatarUrl: user.avatarUrl, role: user.role as ShellUser["role"],
    level, streak, points: user.points,
  };
  return <DashboardShell user={shell}>{children}</DashboardShell>;
}
