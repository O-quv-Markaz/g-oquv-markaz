import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import type { NotificationType } from "./notifications-core";
import { enqueueForUsers } from "./outbox";

/** Creates an in-app notification. Pass `tx` to create it inside the caller's transaction. */
export async function notify(userId: string, type: NotificationType, payload: Record<string, string | number> = {}, tx?: Prisma.TransactionClient) {
  const client = tx ?? db;
  const off = await client.notificationPref.findFirst({ where: { userId, type, inApp: false }, select: { id: true } }); // "My notifications": in-app switched off for this type
  const row = off ? null : await client.notification.create({ data: { userId, type, payload: JSON.stringify(payload) } });
  await enqueueForUsers([userId], type, payload, client).catch(() => undefined); // the Telegram copy (only when linked and allowed)
  return row;
}
export async function unreadCount(userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}

/** Many recipients at once (announcements): batched inserts, fast enough for hundreds of students. */
export async function notifyMany(userIds: readonly string[], type: NotificationType, payload: Record<string, string | number> = {}, opts: { telegram?: boolean } = {}) {
  const json = JSON.stringify(payload);
  const unique = [...new Set(userIds)];
  const off = new Set((await db.notificationPref.findMany({ where: { userId: { in: unique }, type, inApp: false }, select: { userId: true } })).map((p) => p.userId));
  const targets = unique.filter((id) => !off.has(id));
  for (let i = 0; i < targets.length; i += 500) await db.notification.createMany({ data: targets.slice(i, i + 500).map((userId) => ({ userId, type, payload: json })) });
  if (opts.telegram !== false) await enqueueForUsers(unique, type, payload).catch(() => undefined);
  return unique.length;
}
