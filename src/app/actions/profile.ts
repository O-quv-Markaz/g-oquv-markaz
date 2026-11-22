"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { clearLeaderboardCache } from "@/lib/leaderboard";
import { can } from "@/lib/permissions";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { normalizeSearch } from "@/lib/search";
import { userForAction } from "@/lib/session";
import { changePasswordSchema, fieldErrors, profileSchema } from "@/lib/validation";
import { headers } from "next/headers";

export type ActionResult = { ok: true } | { ok: false; errors: Record<string, string> };

export async function updateProfileAction(input: unknown): Promise<ActionResult> {
  const user = await userForAction();
  if (!user) return { ok: false, errors: { form: "unauthorized" } };
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;
  if (user.role === "STUDENT" && !d.dateOfBirth) return { ok: false, errors: { dateOfBirth: "dobRequired" } };

  const clash = await db.user.findFirst({
    where: { id: { not: user.id }, OR: [{ phone: d.phone }, ...(d.email ? [{ email: d.email }] : [])] },
    select: { id: true },
  });
  if (clash) return { ok: false, errors: { form: "updateFailed" } };

  await db.user.update({
    where: { id: user.id },
    data: {
      fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), bio: d.bio, phone: d.phone, email: d.email,
      dateOfBirth: d.dateOfBirth ? new Date(d.dateOfBirth) : null, gender: d.gender || null,
      region: d.region, district: d.district, address: d.address, guardianPhone: d.guardianPhone,
      interests: JSON.stringify(d.interests),
      preferredLocale: d.preferredLocale, preferredTheme: d.preferredTheme,
    },
  });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function changePasswordAction(input: unknown): Promise<ActionResult> {
  const user = await userForAction();
  if (!user) return { ok: false, errors: { form: "unauthorized" } };
  if (!rateLimit(`pw:${user.id}:${clientIp(await headers())}`, 6, 15 * 60_000).ok) {
    return { ok: false, errors: { form: "rateLimited" } };
  }
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

  const row = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!row || !(await bcrypt.compare(parsed.data.currentPassword, row.passwordHash))) {
    return { ok: false, errors: { currentPassword: "currentPasswordWrong" } };
  }
  await db.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(parsed.data.newPassword, 12) } });
  return { ok: true };
}

/** No-ops for visitors; persists the choice for logged-in users. */
export async function setPreferenceAction(pref: { locale?: string; theme?: string }) {
  const user = await userForAction();
  if (!user) return;
  const data: { preferredLocale?: string; preferredTheme?: string } = {};
  if (pref.locale && ["en", "uz", "ru"].includes(pref.locale)) data.preferredLocale = pref.locale;
  if (pref.theme && ["light", "dark"].includes(pref.theme)) data.preferredTheme = pref.theme;
  if (Object.keys(data).length) await db.user.update({ where: { id: user.id }, data });
}

/** "Show me on leaderboards": a student changes ONLY their own switch. */
export async function setLeaderboardVisibleAction(visible: unknown): Promise<{ ok: boolean }> {
  const user = await userForAction(["STUDENT"]);
  const v = z.boolean().safeParse(visible);
  if (!user || !v.success || !can(user, "leaderboard:privacy", { id: user.id })) return { ok: false };
  await db.user.update({ where: { id: user.id }, data: { leaderboardVisible: v.data } });
  clearLeaderboardCache();
  revalidatePath("/", "layout");
  return { ok: true };
}
