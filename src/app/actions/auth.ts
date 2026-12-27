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

/** Open sign-up is closed (Stage 6): accounts are opened by the admin only. Kept as a refusing endpoint so an old client or a crafted POST can never create an account. */
export async function registerAction(_input?: unknown): Promise<AuthResult> {
  void _input;
  return { ok: false, errors: { form: "registrationClosed" } };
}

export async function logoutAction(locale: string) {
  await signOut({ redirectTo: `/${["en", "uz", "ru"].includes(locale) ? locale : "uz"}/login` });
}

export async function currentRole(): Promise<Role | null> {
  return ((await auth())?.user?.role as Role | undefined) ?? null;
}
