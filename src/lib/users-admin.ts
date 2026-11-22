import "server-only";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { audit } from "./audit";
import { db } from "./db";
import { getNow } from "./now";
import { can, type Action } from "./permissions";
import { normalizeUzPhone } from "./phone";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { generateTempPassword } from "./temp-password";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type UserErr = { ok: false; code: "forbidden" | "invalid" | "phoneTaken" | "emailTaken" | "notFound" | "self" | "lastAdmin" | "notStaff" };
const ok = (u: U) => can(u, "users:manage");

export async function listStaff(u: U) {
  if (!ok(u)) return null;
  const rows = await db.user.findMany({ where: { role: { in: ["ADMIN", "TEACHER"] } }, orderBy: [{ role: "asc" }, { nameSearch: "asc" }], select: { id: true, fullName: true, phone: true, email: true, role: true, status: true, lastLoginAt: true, phoneVerifiedAt: true, telegramChatId: true } });
  return rows.map((r) => ({ id: r.id, fullName: r.fullName, phone: r.phone, email: r.email, role: r.role, status: r.status, lastLoginAt: r.lastLoginAt?.toISOString() ?? null, verified: !!r.phoneVerifiedAt, telegram: !!r.telegramChatId }));
}

export const createStaffSchema = z.object({ fullName: z.string().trim().min(2).max(80), phone: z.string().max(30), email: z.string().trim().max(120).optional().default(""), role: z.enum(["ADMIN", "TEACHER"]) });
/** Creates another admin or teacher with a one-time temporary password (shown once, must be changed at first login). */
export async function createStaff(u: U, input: unknown): Promise<{ ok: true; id: string; tempPassword: string } | UserErr> {
  if (!ok(u)) return { ok: false, code: "forbidden" };
  const p = createStaffSchema.safeParse(input); if (!p.success) return { ok: false, code: "invalid" };
  const phone = normalizeUzPhone(p.data.phone); if (!phone) return { ok: false, code: "invalid" };
  const email = p.data.email ? z.email().safeParse(p.data.email.toLowerCase()) : null;
  if (p.data.email && !email?.success) return { ok: false, code: "invalid" };
  if (await db.user.findUnique({ where: { phone }, select: { id: true } })) return { ok: false, code: "phoneTaken" };
  if (email?.success && (await db.user.findUnique({ where: { email: email.data }, select: { id: true } }))) return { ok: false, code: "emailTaken" };
  const tempPassword = generateTempPassword();
  const row = await db.user.create({ data: { role: p.data.role, fullName: p.data.fullName, nameSearch: normalizeSearch(p.data.fullName), phone, email: email?.success ? email.data : null, passwordHash: await bcrypt.hash(tempPassword, 12), mustChangePassword: true, onboardingCompletedAt: getNow() }, select: { id: true } });
  await audit({ actorId: u.id, action: "user.create", entityType: "User", entityId: row.id, metadata: { role: p.data.role } });
  return { ok: true, id: row.id, tempPassword };
}

async function staffTarget(id: string) { return db.user.findFirst({ where: { id, role: { in: ["ADMIN", "TEACHER"] } }, select: { id: true, role: true, status: true } }); }
export async function setStaffActive(u: U, id: string, active: boolean): Promise<{ ok: true } | UserErr> {
  if (!ok(u)) return { ok: false, code: "forbidden" };
  const t = await staffTarget(id); if (!t) return { ok: false, code: "notStaff" };
  if (!active && t.id === u.id) return { ok: false, code: "self" };
  if (!active && t.role === "ADMIN" && (await db.user.count({ where: { role: "ADMIN", status: "ACTIVE", id: { not: t.id } } })) === 0) return { ok: false, code: "lastAdmin" };
  await db.user.update({ where: { id }, data: { status: active ? "ACTIVE" : "INACTIVE" } });
  await audit({ actorId: u.id, action: active ? "user.activate" : "user.deactivate", entityType: "User", entityId: id });
  return { ok: true };
}
/** One-time temporary password; older sessions of that account stop working (passwordChangedAt). */
export async function resetStaffPassword(u: U, id: string): Promise<{ ok: true; tempPassword: string } | UserErr> {
  if (!ok(u)) return { ok: false, code: "forbidden" };
  const t = await staffTarget(id); if (!t) return { ok: false, code: "notStaff" };
  if (t.id === u.id) return { ok: false, code: "self" };
  const tempPassword = generateTempPassword();
  await db.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(tempPassword, 12), mustChangePassword: true, passwordChangedAt: getNow() } });
  await audit({ actorId: u.id, action: "user.password.reset", entityType: "User", entityId: id, metadata: { via: "admin" } });
  return { ok: true, tempPassword };
}

/** Read-only matrix for the screen (kept in code next to permissions.ts so it cannot drift: the test compares it to can()). */
export const MATRIX_ROWS = [
  { key: "students", actions: ["student:list", "student:read"] },
  { key: "groups", actions: ["group:create", "group:update"] },
  { key: "payments", actions: ["payment:record", "payment:void", "billing:readCenter"] },
  { key: "reports", actions: ["report:view", "report:finance"] },
  { key: "accounting", actions: ["expense:manage", "payroll:manage", "pnl:view"] },
  { key: "settings", actions: ["center:manage", "settings:notifications", "settings:payments", "users:manage"] },
  { key: "audit", actions: ["audit:read"] },
] as const;

/** A row is "full" when the role may do every action in it, "none" when it may do none, otherwise "limited" (e.g. own groups only). */
export function levelFor(role: "ADMIN" | "TEACHER" | "STUDENT", actions: readonly string[]): "full" | "limited" | "none" {
  const n = actions.filter((a) => can({ id: "x", role }, a as Action, {})).length;
  return n === actions.length ? "full" : n === 0 ? "none" : "limited";
}
