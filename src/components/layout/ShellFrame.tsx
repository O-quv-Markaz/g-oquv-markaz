import { learningStreak } from "@/lib/learn-views";
import { getNow } from "@/lib/now";
import { db } from "@/lib/db";
import { levelProgress } from "@/lib/xp-core";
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
  const stats = user.role === "STUDENT" ? await db.userStats.findUnique({ where: { userId: user.id } }) : null;
  const unread = await db.notification.count({ where: { userId: user.id, readAt: null } });
  const lp = levelProgress(stats?.totalXp ?? 0);
  const shell: ShellUser = {
    xp: { level: lp.level, percent: lp.percent, intoLevel: lp.intoLevel, levelSize: lp.levelSize, toNext: lp.toNext, totalXp: lp.totalXp }, unread,
    name: user.fullName, avatarUrl: user.avatarUrl, role: user.role as ShellUser["role"],
    level, streak, points: lp.totalXp,
  };
  return <DashboardShell user={shell}>{children}</DashboardShell>;
}
