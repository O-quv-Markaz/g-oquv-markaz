import "server-only";
import QRCode from "qrcode";
import { audit } from "./audit";
import { db } from "./db";
import { getNow } from "./now";
import { can } from "./permissions";
import type { CurrentUser } from "./session";
import { unlinkChat } from "./outbox";
import { botAvailable, botUsername, deepLink, isSimulated } from "./telegram";
import { TOKEN_TTL_MS, hashToken, newToken } from "./telegram-core";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type LinkErr = { ok: false; code: "forbidden" | "notFound" | "noBot" | "noGuardianPhone" | "rateLimited" };
export type LinkStart = { ok: true; link: string; qr: string; expiresAt: string; simulated: boolean; bot: string };

/** Issues a one-time token (15 minutes). Earlier unused tokens of the same kind for the same person are invalidated. */
async function issue(purpose: "VERIFY" | "GUARDIAN", userId: string, now: Date): Promise<LinkStart> {
  await db.telegramToken.deleteMany({ where: { userId, purpose, usedAt: null } });
  const raw = newToken();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
  await db.telegramToken.create({ data: { tokenHash: hashToken(raw), purpose, userId, expiresAt } });
  const link = deepLink(raw);
  return { ok: true, link, qr: await QRCode.toDataURL(link, { margin: 1, width: 240 }), expiresAt: expiresAt.toISOString(), simulated: isSimulated(), bot: botUsername() };
}

/** "Verify in Telegram": the person links THEIR OWN chat and proves their registered phone (the account's own phone only). */
export async function startVerify(u: U, now: Date = getNow()): Promise<LinkStart | LinkErr> {
  if (!can(u, "telegram:linkSelf", { id: u.id })) return { ok: false, code: "forbidden" };
  if (!botAvailable()) return { ok: false, code: "noBot" };
  return issue("VERIFY", u.id, now);
}
/** "Connect parent in Telegram" for a student: the student, an admin, or a teacher of that student. */
export async function startGuardian(u: U, studentId: string, now: Date = getNow()): Promise<LinkStart | LinkErr> {
  const st = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, guardianPhone: true, enrollments: { select: { group: { select: { teacherId: true } } } } } });
  if (!st) return { ok: false, code: "notFound" };
  const teacherIds = st.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x);
  if (!can(u, "telegram:linkStudent", { id: st.id, groupTeacherIds: teacherIds })) return { ok: false, code: "forbidden" };
  if (!botAvailable()) return { ok: false, code: "noBot" };
  if (!st.guardianPhone) return { ok: false, code: "noGuardianPhone" };
  return issue("GUARDIAN", st.id, now);
}

export async function ownStatus(userId: string) {
  const r = await db.user.findUnique({ where: { id: userId }, select: { phoneVerifiedAt: true, telegramChatId: true, telegramLang: true } });
  return { verified: !!r?.phoneVerifiedAt, linked: !!r?.telegramChatId, lang: r?.telegramLang ?? null };
}
export async function unlinkOwn(u: U): Promise<{ ok: boolean }> {
  if (!can(u, "telegram:linkSelf", { id: u.id })) return { ok: false };
  const r = await db.user.findUnique({ where: { id: u.id }, select: { telegramChatId: true } });
  if (r?.telegramChatId) { await unlinkChat(r.telegramChatId); await audit({ actorId: u.id, action: "telegram.unlink", entityType: "User", entityId: u.id }); }
  return { ok: true };
}
export async function guardianStatus(u: U, studentId: string): Promise<{ linked: number; guardianPhone: string | null } | null> {
  const st = await db.user.findFirst({ where: { id: studentId, role: "STUDENT" }, select: { id: true, guardianPhone: true, enrollments: { select: { group: { select: { teacherId: true } } } } } });
  if (!st) return null;
  const teacherIds = st.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x);
  if (!can(u, "telegram:linkStudent", { id: st.id, groupTeacherIds: teacherIds })) return null;
  return { linked: st.guardianPhone ? await db.telegramGuardian.count({ where: { phone: st.guardianPhone } }) : 0, guardianPhone: st.guardianPhone };
}
