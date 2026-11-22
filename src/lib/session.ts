import "server-only";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { auth } from "./auth";
import { db } from "./db";
import type { Role } from "./access";
import { homeForRole } from "./access";
import { sessionPredatesPasswordChange } from "./telegram-core";

/** Fields that are safe to hand to client components. Never includes passwordHash. */
export const safeUserSelect = {
  id: true, role: true, phone: true, email: true, fullName: true, avatarUrl: true, coverUrl: true,
  bio: true, dateOfBirth: true, gender: true, region: true, district: true, address: true,
  guardianPhone: true, interests: true, preferredLocale: true, preferredTheme: true,
  points: true, streakDays: true, onboardingCompletedAt: true, createdAt: true,
  status: true, mustChangePassword: true, leaderboardVisible: true, phoneVerifiedAt: true, telegramChatId: true,
} as const;

export async function getCurrentUser() {
  const session = await auth();
  if (!session?.user?.id) return null;
  const row = await db.user.findUnique({ where: { id: session.user.id }, select: { ...safeUserSelect, passwordChangedAt: true } });
  if (!row) return null;
  const { passwordChangedAt, ...user } = row;
  // Sessions issued before a password reset are rejected (loginAt is in seconds).
  if (sessionPredatesPasswordChange(Number(session.user.loginAt ?? 0), passwordChangedAt)) return null;
  // Deactivated or archived accounts are treated as signed out immediately, even with a valid token.
  return user.status === "ACTIVE" ? user : null;
}
export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Server-side guard (defense in depth next to middleware). */
export async function requireUser(roles: Role[], opts: { allowMustChange?: boolean } = {}): Promise<CurrentUser> {
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect(`/api/auth/clear?locale=${locale}`);
  // Users with a temporary password can use nothing else until they set their own.
  if (user.mustChangePassword && !opts.allowMustChange) redirect(`/${locale}/set-password`);
  if (!roles.includes(user.role as Role)) redirect(`/${locale}${homeForRole(user.role as Role)}`);
  return user;
}

/** Guard for server actions / route handlers: returns null instead of redirecting. */
export async function userForAction(roles?: Role[], opts: { allowMustChange?: boolean } = {}): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.mustChangePassword && !opts.allowMustChange) return null;
  if (roles && !roles.includes(user.role as Role)) return null;
  return user;
}
