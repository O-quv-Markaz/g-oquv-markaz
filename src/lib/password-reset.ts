import "server-only";
import bcrypt from "bcryptjs";
import { audit } from "./audit";
import { db } from "./db";
import { getNow } from "./now";
import { botText, CODE_TTL_MS, hashCode, isBotLang, MAX_ATTEMPTS, newCode, safeEqual, secretState, type BotLang } from "./telegram-core";
import { reply } from "./outbox";
import { normalizeUzPhone } from "./phone";
import { rateLimit } from "./rate-limit";
import { passwordField } from "./validation";

/** Identical for every outcome, so the form never reveals whether an account exists or has Telegram linked. */
export const RESET_GENERIC = { ok: true as const };
const DUMMY = bcrypt.hashSync("dummy-reset-password", 10);

/** Step 1: phone -> a 6-digit code to the linked chat. Rate limited per phone and per IP; the answer never depends on the account. */
export async function requestReset(phoneInput: string, ip: string, now: Date = getNow()): Promise<{ ok: true } | { ok: false; code: "invalidPhone" }> {
  const phone = normalizeUzPhone(phoneInput);
  if (!phone) return { ok: false, code: "invalidPhone" };
  if (!rateLimit(`reset:ip:${ip}`, 10, 10 * 60_000).ok || !rateLimit(`reset:phone:${phone}`, 3, 10 * 60_000).ok) return RESET_GENERIC; // silently dropped
  const user = await db.user.findUnique({ where: { phone }, select: { id: true, status: true, telegramChatId: true, telegramLang: true, preferredLocale: true } });
  if (!user || user.status !== "ACTIVE" || !user.telegramChatId) { await bcrypt.compare("x", DUMMY); return RESET_GENERIC; } // similar timing
  await sendResetCode(user, user.telegramChatId, now);
  return RESET_GENERIC;
}

/** Creates a fresh 6-digit code (only the newest one works) and sends it to the chat. Used by the website form and by the bot's "reset password" button. */
export async function sendResetCode(user: { id: string; telegramLang: string | null; preferredLocale: string }, chatId: string, now: Date = getNow(), via: "telegram" | "bot" = "telegram"): Promise<void> {
  const code = newCode();
  await db.$transaction([
    db.passwordResetCode.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } }),
    db.passwordResetCode.create({ data: { userId: user.id, codeHash: hashCode(code, user.id), expiresAt: new Date(now.getTime() + CODE_TTL_MS) } }),
  ]);
  const lang: BotLang = isBotLang(user.telegramLang) ? user.telegramLang : isBotLang(user.preferredLocale) ? user.preferredLocale : "uz";
  await reply(chatId, botText("resetCode", lang, { code }), { secret: true, key: "PASSWORD_RESET", userId: user.id });
  await audit({ actorId: user.id, action: "password.reset.requested", entityType: "User", entityId: user.id, metadata: { via } });
}

export type ConfirmResult = { ok: true } | { ok: false; code: "invalidCode" | "weakPassword" | "invalidPhone" };
/** Step 2: phone + code + new password. Max 5 wrong tries per code; every failure looks the same. */
export async function confirmReset(phoneInput: string, code: string, newPassword: string, ip: string, now: Date = getNow()): Promise<ConfirmResult> {
  const phone = normalizeUzPhone(phoneInput);
  if (!phone) return { ok: false, code: "invalidPhone" };
  if (!passwordField.safeParse(newPassword).success) return { ok: false, code: "weakPassword" };
  if (!rateLimit(`resetc:ip:${ip}`, 20, 10 * 60_000).ok || !rateLimit(`resetc:phone:${phone}`, 10, 10 * 60_000).ok) return { ok: false, code: "invalidCode" };
  const user = await db.user.findUnique({ where: { phone }, select: { id: true, status: true } });
  const row = user && user.status === "ACTIVE" ? await db.passwordResetCode.findFirst({ where: { userId: user.id, usedAt: null }, orderBy: { createdAt: "desc" } }) : null;
  if (!user || !row || secretState(row, now) !== "ok" || !/^\d{6}$/.test(code)) { await bcrypt.compare("x", DUMMY); return { ok: false, code: "invalidCode" }; }
  if (!safeEqual(hashCode(code, user.id), row.codeHash)) {
    await db.passwordResetCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } });
    return { ok: false, code: "invalidCode" };
  }
  const hash = await bcrypt.hash(newPassword, 12);
  const done = await db.$transaction(async (tx) => {
    const claim = await tx.passwordResetCode.updateMany({ where: { id: row.id, usedAt: null, attempts: { lt: MAX_ATTEMPTS } }, data: { usedAt: now } });
    if (claim.count === 0) return false; // used in parallel
    await tx.user.update({ where: { id: user.id }, data: { passwordHash: hash, passwordChangedAt: now, mustChangePassword: false } });
    await audit({ actorId: user.id, action: "password.reset", entityType: "User", entityId: user.id, metadata: { via: "telegram" } }, tx);
    return true;
  });
  if (!done) return { ok: false, code: "invalidCode" };
  const u = await db.user.findUnique({ where: { id: user.id }, select: { telegramChatId: true, telegramLang: true } });
  if (u?.telegramChatId) await reply(u.telegramChatId, botText("passwordChanged", isBotLang(u.telegramLang) ? u.telegramLang : "uz"), { userId: user.id });
  return { ok: true };
}
