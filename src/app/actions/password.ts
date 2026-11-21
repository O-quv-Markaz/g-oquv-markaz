"use server";

import bcrypt from "bcryptjs";
import { homeForRole, type Role } from "@/lib/access";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { userForAction } from "@/lib/session";
import { fieldErrors, passwordField } from "@/lib/validation";
import { z } from "zod";

const schema = z
  .object({ newPassword: passwordField, confirmPassword: z.string().min(1, "confirmRequired") })
  .refine((v) => v.newPassword === v.confirmPassword, { path: ["confirmPassword"], message: "passwordMismatch" });

export type SetPasswordResult = { ok: true; redirectTo: string } | { ok: false; errors: Record<string, string> };

/** Forced password change after a temporary password. Clears mustChangePassword and logs the event. */
export async function setNewPasswordAction(input: unknown, locale: string): Promise<SetPasswordResult> {
  const user = await userForAction(undefined, { allowMustChange: true });
  if (!user) return { ok: false, errors: { form: "unauthorized" } };
  if (!user.mustChangePassword) return { ok: true, redirectTo: `/${locale}${homeForRole(user.role as Role)}` };

  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: fieldErrors(parsed.error) };

  const row = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (row && (await bcrypt.compare(parsed.data.newPassword, row.passwordHash))) {
    return { ok: false, errors: { newPassword: "passwordSame" } }; // must differ from the temporary one
  }
  const hash = await bcrypt.hash(parsed.data.newPassword, 12);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash, mustChangePassword: false } });
    await audit({ actorId: user.id, action: "password.changed", entityType: "User", entityId: user.id, metadata: { forced: true } }, tx);
  });
  const loc = user.preferredLocale || locale;
  return { ok: true, redirectTo: `/${loc}${homeForRole(user.role as Role)}` };
}
