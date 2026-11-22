"use server";

import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { AuthError } from "next-auth";
import { homeForRole, type Role } from "@/lib/access";
import { auth, signIn, signOut } from "@/lib/auth";
import { db } from "@/lib/db";
import { getNotifySettings } from "@/lib/notify-settings";
import { botAvailable } from "@/lib/telegram";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { normalizeSearch } from "@/lib/search";
import { fieldErrors, loginSchema, registerSchema } from "@/lib/validation";

export type AuthResult =
  | { ok: true; redirectTo: string; theme?: string; locale?: string }
  | { ok: false; errors: Record<string, string> };

async function credentialsSignIn(identifier: string, password: string, remember: boolean) {
  try {
    await signIn("credentials", { identifier, password, remember: String(remember), redirect: false });
    return null;
  } catch (e) {
    if (e instanceof AuthError) return (e as AuthError & { code?: string }).code === "rate_limited" ? "rateLimited" : "loginFailed";
    throw e;
  }
}

export async function loginAction(input: unknown, locale: string, callbackUrl?: string): Promise<AuthResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const { identifier, password, remember } = parsed.data;

  const err = await credentialsSignIn(identifier.value, password, remember);
  // One generic message for wrong phone/email/password (no user enumeration).
  if (err) return { ok: false, errors: { form: err } };

  const user = await db.user.findFirst({
    where: identifier.kind === "email" ? { email: identifier.value } : { phone: identifier.value },
    select: { role: true, preferredLocale: true, preferredTheme: true, mustChangePassword: true },
  });
  const role = (user?.role ?? "STUDENT") as Role;
  const loc = user?.preferredLocale ?? locale;
  const cb = callbackUrl && callbackUrl.startsWith("/") && !callbackUrl.startsWith("//") ? callbackUrl.replace(/^\/(en|uz|ru)(?=\/)/, "") : null;
  const dest = user?.mustChangePassword ? "/set-password" : cb && cb !== "/" ? cb : homeForRole(role);
  return { ok: true, redirectTo: `/${loc}${dest}`, theme: user?.preferredTheme, locale: loc };
}

export async function registerAction(input: unknown): Promise<AuthResult> {
  const ip = clientIp(await headers());
  if (!rateLimit(`register:${ip}`, 8, 15 * 60_000).ok) return { ok: false, errors: { form: "rateLimited" } };

  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };
  const d = parsed.data;

  const exists = await db.user.findFirst({
    where: { OR: [{ phone: d.phone }, ...(d.email ? [{ email: d.email }] : [])] },
    select: { id: true },
  });
  // Deliberately vague: does not reveal which identifier is taken.
  if (exists) return { ok: false, errors: { form: "registerFailed" } };

  await db.user.create({
    data: {
      role: "STUDENT", // registration always creates a student
      fullName: d.fullName,
      nameSearch: normalizeSearch(d.fullName),
      phone: d.phone,
      email: d.email,
      passwordHash: await bcrypt.hash(d.password, 12),
      dateOfBirth: new Date(d.dateOfBirth),
      gender: d.gender || null,
      region: d.region,
      district: d.district,
      guardianPhone: d.guardianPhone,
      preferredLocale: d.locale,
    },
  });
  const err = await credentialsSignIn(d.phone, d.password, false);
  if (err) return { ok: false, errors: { form: err } };
  // Phone verification through Telegram comes first unless it is switched OFF (or no bot exists to talk to).
  const step = (await getNotifySettings()).phoneVerification !== "OFF" && botAvailable() ? "verify-phone" : "onboarding";
  return { ok: true, redirectTo: `/${d.locale}/${step}`, locale: d.locale };
}

export async function logoutAction(locale: string) {
  await signOut({ redirectTo: `/${["en", "uz", "ru"].includes(locale) ? locale : "en"}/login` });
}

export async function currentRole(): Promise<Role | null> {
  return ((await auth())?.user?.role as Role | undefined) ?? null;
}
