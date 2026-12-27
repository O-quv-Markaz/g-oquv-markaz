import "server-only";
import { db } from "./db";
import { getNow } from "./now";
import { getNotifySettings } from "./notify-settings";
import type { NotificationType } from "./notifications-core";
import { enqueue, guardianChats, renderText } from "./outbox";
import { inQuietHours, quietEndsAt } from "./telegram-core";

type P = Record<string, string | number>;

/** Parents with an ACTIVE link to this student, whose own account is active. */
export async function parentsOf(studentId: string) {
  const rows = await db.parentStudent.findMany({
    where: { studentId, status: "ACTIVE", parent: { role: "PARENT", status: "ACTIVE" } },
    select: { parent: { select: { id: true, telegramChatId: true, telegramLang: true, preferredLocale: true } } },
  });
  return rows.map((r) => r.parent);
}

/** Idempotency ledger (an IN_APP outbox row with a unique key): true the first time an event is seen for this key. */
async function claimOnce(dedupeKey: string, userId: string, type: NotificationType, now: Date): Promise<boolean> {
  const row = await enqueue({ channel: "IN_APP", userId, chatId: "", templateKey: type, text: "", dedupeKey, immediate: true, now });
  if (!row) return false;
  await db.outbox.update({ where: { id: row.id }, data: { status: "SENT", sentAt: now } });
  return true;
}

/** Would a Telegram message queued now be held by quiet hours until after `notAfter`? (lesson reminders are useless once the lesson began) */
export async function heldPast(now: Date, notAfter: Date): Promise<boolean> {
  const s = await getNotifySettings();
  return s.quietEnabled && inQuietHours(now, s.quietStart, s.quietEnd) && quietEndsAt(now, s.quietStart, s.quietEnd).getTime() > notAfter.getTime();
}

export interface NotifyParentsOpts { now?: Date; /** skip the Telegram copy when quiet hours would delay it past this instant */ telegramNotAfter?: Date }
/**
 * Tells every ACTIVE parent of a student: an in-app notification (unless they switched it off for this type) and, when the parent linked their own
 * Telegram, a copy (unless switched off, or the same chat already receives the guardian message of this student). Once per `dedupeKey` and parent.
 * `payload` may be a function: it runs only when at least one parent has not been told yet (the weekly report is expensive to build).
 * Returns the number of parents told. The payload always carries `child` (the student id) so the message links to that child's page.
 */
export async function notifyParentsOf(studentId: string, type: NotificationType, payload: P | (() => Promise<P>), dedupeKey: string, opts: NotifyParentsOpts = {}): Promise<number> {
  const now = opts.now ?? getNow();
  if (!(await getNotifySettings()).parentNotices) return 0;
  const parents = await parentsOf(studentId);
  if (!parents.length) return 0;
  const fresh: typeof parents = [];
  for (const p of parents) if (await claimOnce(`${dedupeKey}:p:${p.id}`, p.id, type, now)) fresh.push(p);
  if (!fresh.length) return 0;
  const body: P = { ...(typeof payload === "function" ? await payload() : payload), child: studentId };
  const guardianChatIds = new Set((await guardianChats(studentId)).map((g) => g.chatId));
  const holdTelegram = opts.telegramNotAfter ? await heldPast(now, opts.telegramNotAfter) : false;
  const prefs = await db.notificationPref.findMany({ where: { userId: { in: fresh.map((p) => p.id) }, type }, select: { userId: true, inApp: true, telegram: true } });
  const pref = new Map(prefs.map((x) => [x.userId, x]));
  for (const p of fresh) {
    if (pref.get(p.id)?.inApp !== false) await db.notification.create({ data: { userId: p.id, type, payload: JSON.stringify(body) } });
    if (!p.telegramChatId || pref.get(p.id)?.telegram === false || guardianChatIds.has(p.telegramChatId) || holdTelegram) continue;
    const lang = p.telegramLang ?? p.preferredLocale;
    await enqueue({ userId: p.id, chatId: p.telegramChatId, templateKey: type, payload: body, text: renderText(type, body, lang), dedupeKey: `${dedupeKey}:p:${p.id}:tg`, now });
  }
  return fresh.length;
}
