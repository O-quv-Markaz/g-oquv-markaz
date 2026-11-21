import { loadAnswers } from "@/lib/onboarding-db";
import type { CurrentUser } from "@/lib/session";
import { DashboardShell, type ShellUser } from "./DashboardShell";

/** Server wrapper: builds the shell user from the DB row (never includes the password hash). */
export async function ShellFrame({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  let level = "—";
  if (user.role === "STUDENT") {
    const a = await loadAnswers(user.id);
    const cur = a.currentLevel;
    level = cur === "beginner" ? "A0" : typeof cur === "string" && cur !== "unknown" ? cur : "—";
  }
  const shell: ShellUser = {
    name: user.fullName, avatarUrl: user.avatarUrl, role: user.role as ShellUser["role"],
    level, streak: user.streakDays, points: user.points,
  };
  return <DashboardShell user={shell}>{children}</DashboardShell>;
}
