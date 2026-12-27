import { randomUUID } from "node:crypto";
import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { getNotifySettings } from "./notify-settings";
import { NOTIFICATION_TEMPLATES, safeLang, type NotificationType } from "./notifications-core";
import { can } from "./permissions";
import { getNow } from "./now";
import type { CurrentUser } from "./session";
import { isBotLang, quietEndsAt, inQuietHours, type BotLang } from "./telegram-core";
import { isSimulated, sendFile, sendMessage, type Keyboard } from "./telegram";
import { audit } from "./audit";

type Client = Prisma.TransactionClient | typeof db;
export const MAX_SEND_ATTEMPTS = 5;
const appUrl = () => (process.env.APP_URL ?? "").replace(/\/$/, "");

export interface EnqueueInput {
  userId?: string | null; guardianId?: string | null; chatId: string; templateKey: string; payload?: Record<string, string | number>; text: string;
  dedupeKey?: string; /** bot replies and codes are sent at once, never held for quiet hours */ immediate?: boolean; now?: Date; channel?: "TELEGRAM" | "IN_APP";
}
/** Queues a message (null when the dedupe key already exists: the event was handled before). Quiet hours push `scheduledAt` to the morning. */
export async function enqueue(i: EnqueueInput, client: Client = db): Promise<{ id: string } | null> {
  const now = i.now ?? getNow();
  let scheduledAt = now;
  if (!i.immediate) { const s = await getNotifySettings(client); if (s.quietEnabled && inQuietHours(now, s.quietStart, s.quietEnd)) scheduledAt = quietEndsAt(now, s.quietStart, s.quietEnd); }
  const data = { channel: i.channel ?? "TELEGRAM", userId: i.userId ?? null, guardianId: i.guardianId ?? null, chatId: i.chatId, templateKey: i.templateKey, payload: JSON.stringify(i.payload ?? {}), text: i.text, scheduledAt, dedupeKey: i.dedupeKey ?? null };
  if (!i.dedupeKey) return client.outbox.create({ data, select: { id: true } });
  // A unique violation would abort a surrounding PostgreSQL transaction, so a repeated event is skipped in SQL (ON CONFLICT DO NOTHING).
  const id = randomUUID();
  const r = await client.outbox.createMany({ data: [{ id, ...data }], skipDuplicates: true });
  return r.count > 0 ? { id } : null;
}

/** Title + body of a notification type in a language, plus a link when APP_URL is configured. */
export function renderText(type: NotificationType, payload: Record<string, string | number>, lang: string, locale?: string): string {
  const t = NOTIFICATION_TEMPLATES[type]?.[safeLang(lang)];
  if (!t) return String(type);
  const href = typeof t.href === "function" ? t.href(payload) : t.href;
  const link = appUrl() ? `\n${appUrl()}/${locale ?? safeLang(lang)}${href}` : "";
  return `${t.title(payload)}\n${t.body(payload)}${link}`;
}

/** The Telegram copy of an in-app notification: only when the user linked a chat and did not switch Telegram off for this type. */
export async function enqueueForUsers(userIds: readonly string[], type: NotificationType, payload: Record<string, string | number> = {}, client: Client = db, dedupePrefix?: string) {
  const ids = [...new Set(userIds)]; if (ids.length === 0) return 0;
  const [users, prefs] = await Promise.all([
    client.user.findMany({ where: { id: { in: ids }, telegramChatId: { not: null } }, select: { id: true, telegramChatId: true, telegramLang: true, preferredLocale: true } }),
    client.notificationPref.findMany({ where: { userId: { in: ids }, type, telegram: false }, select: { userId: true } }),
  ]);
  const off = new Set(prefs.map((p) => p.userId)); let n = 0;
  for (const u of users) {
    if (off.has(u.id) || !u.telegramChatId) continue;
    const lang = u.telegramLang ?? u.preferredLocale;
    if (await enqueue({ userId: u.id, chatId: u.telegramChatId, templateKey: type, payload, text: renderText(type, payload, lang), dedupeKey: dedupePrefix ? `${dedupePrefix}:${u.id}` : undefined }, client)) n++;
  }
  return n;
}

/** Guardian chats of a student (matched by guardianPhone), as recipients. Siblings share one guardian chat. */
export async function guardianChats(studentId: string, client: Client = db) {
  const st = await client.user.findUnique({ where: { id: studentId }, select: { guardianPhone: true } });
  if (!st?.guardianPhone) return [];
  return client.telegramGuardian.findMany({ where: { phone: st.guardianPhone }, select: { id: true, chatId: true, language: true } });
}
export async function enqueueForGuardians(studentId: string, type: NotificationType, payload: Record<string, string | number>, dedupeKey: string, client: Client = db) {
  let n = 0;
  for (const g of await guardianChats(studentId, client)) {
    if (await enqueue({ guardianId: g.id, chatId: g.chatId, templateKey: type, payload, text: renderText(type, payload, g.language), dedupeKey: `${dedupeKey}:g:${g.id}` }, client)) n++;
  }
  return n;
}

// ---------------------------------------------------------------- unlinking and direct replies
export async function unlinkChat(chatId: string) {
  await db.user.updateMany({ where: { telegramChatId: chatId }, data: { telegramChatId: null, telegramLang: null, telegramLinkedAt: null } });
  await db.telegramGuardian.deleteMany({ where: { chatId } });
  await db.telegramChat.deleteMany({ where: { chatId } });
}
/** A bot reply: logged in the outbox and sent immediately. `secret` texts (reset codes) are stored redacted, except in the dev simulator. */
export async function reply(chatId: string, text: string, opts: { keyboard?: Keyboard; key?: string; secret?: boolean; userId?: string | null; file?: { data: Buffer; mime: string } } = {}) {
  const keep = !opts.secret || (isSimulated() && process.env.NODE_ENV !== "production");
  const row = await db.outbox.create({ data: { channel: "TELEGRAM", chatId, userId: opts.userId ?? null, templateKey: opts.key ?? "bot.reply", text: keep ? text : "•••", status: "PENDING", attempts: 1 }, select: { id: true } });
  const r = opts.file ? await sendFile(chatId, opts.file.data, opts.file.mime, text, opts.keyboard) : await sendMessage(chatId, text, opts.keyboard);
  await db.outbox.update({ where: { id: row.id }, data: { status: r.status, sentAt: r.status === "FAILED" ? null : getNow(), lastError: r.error ?? null } });
  if (r.blocked) await unlinkChat(chatId);
  return r;
}

// ---------------------------------------------------------------- processing: retries, back-off and a per-run rate limit
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export async function processOutbox(now: Date = getNow(), limit = 25): Promise<{ sent: number; failed: number; retried: number }> {
  const rows = await db.outbox.findMany({ where: { status: "PENDING", channel: "TELEGRAM", scheduledAt: { lte: now } }, orderBy: { scheduledAt: "asc" }, take: limit });
  let sent = 0, failed = 0, retried = 0;
  for (const row of rows) {
    const claim = await db.outbox.updateMany({ where: { id: row.id, status: "PENDING", attempts: row.attempts }, data: { attempts: { increment: 1 } } });
    if (claim.count === 0) continue; // another worker took it
    if (!row.chatId) { await db.outbox.update({ where: { id: row.id }, data: { status: "FAILED", lastError: "no chat" } }); failed++; continue; }
    const r = await sendMessage(row.chatId, row.text);
    const attempts = row.attempts + 1;
    if (r.status !== "FAILED") { await db.outbox.update({ where: { id: row.id }, data: { status: r.status, sentAt: now, lastError: null } }); sent++; }
    else if (r.blocked || attempts >= MAX_SEND_ATTEMPTS) { await db.outbox.update({ where: { id: row.id }, data: { status: "FAILED", lastError: r.error ?? "failed" } }); if (r.blocked) await unlinkChat(row.chatId); failed++; }
    else { await db.outbox.update({ where: { id: row.id }, data: { scheduledAt: new Date(now.getTime() + attempts * attempts * 60_000), lastError: r.error ?? "failed" } }); retried++; }
    if (!isSimulated()) await sleep(40); // well under Telegram's ~30 messages / second
  }
  return { sent, failed, retried };
}

// ---------------------------------------------------------------- admin: message log
export interface LogFilters { status?: string; q?: string; page?: number }
export const LOG_PAGE = 30;
export async function listOutbox(u: Pick<CurrentUser, "id" | "role">, f: LogFilters) {
  if (!can(u, "messages:read")) return null;
  const where: Prisma.OutboxWhereInput = { ...(f.status && ["PENDING", "SENT", "FAILED", "SIMULATED"].includes(f.status) ? { status: f.status } : {}), ...(f.q ? { OR: [{ text: { contains: f.q, mode: "insensitive" } }, { templateKey: { contains: f.q, mode: "insensitive" } }] } : {}) };
  const page = Math.max(1, f.page ?? 1);
  const [total, rows, recipients] = await Promise.all([
    db.outbox.count({ where }),
    db.outbox.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * LOG_PAGE, take: LOG_PAGE }),
    Promise.resolve(null),
  ]);
  void recipients;
  const userIds = [...new Set(rows.map((r) => r.userId).filter((x): x is string => !!x))];
  const names = new Map((await db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })).map((x) => [x.id, x.fullName]));
  return { total, page, pages: Math.max(1, Math.ceil(total / LOG_PAGE)), rows: rows.map((r) => ({ id: r.id, channel: r.channel, status: r.status, templateKey: r.templateKey, text: r.text, attempts: r.attempts, lastError: r.lastError, scheduledAt: r.scheduledAt.toISOString(), createdAt: r.createdAt.toISOString(), to: r.userId ? names.get(r.userId) ?? "" : r.guardianId ? "guardian" : "", chat: r.chatId ?? "" })) };
}
export async function resendFailed(u: Pick<CurrentUser, "id" | "role">, id: string | null): Promise<{ ok: true; count: number } | { ok: false }> {
  if (!can(u, "messages:read")) return { ok: false };
  const r = await db.outbox.updateMany({ where: { status: "FAILED", ...(id ? { id } : {}) }, data: { status: "PENDING", attempts: 0, scheduledAt: getNow(), lastError: null } });
  await audit({ actorId: u.id, action: "messages.resend", entityType: "Outbox", entityId: id ?? "all", metadata: { count: r.count } });
  return { ok: true, count: r.count };
}
export { isBotLang };
export type { BotLang };
