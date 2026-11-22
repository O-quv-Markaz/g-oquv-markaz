import "server-only";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import type { NotificationType } from "./notifications-core";

/** Creates an in-app notification. Pass `tx` to create it inside the caller's transaction. */
export async function notify(userId: string, type: NotificationType, payload: Record<string, string | number> = {}, tx?: Prisma.TransactionClient) {
  return (tx ?? db).notification.create({ data: { userId, type, payload: JSON.stringify(payload) } });
}
export async function unreadCount(userId: string): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}

/** Many recipients at once (announcements): batched inserts, fast enough for hundreds of students. */
export async function notifyMany(userIds: readonly string[], type: NotificationType, payload: Record<string, string | number> = {}) {
  const json = JSON.stringify(payload);
  const unique = [...new Set(userIds)];
  for (let i = 0; i < unique.length; i += 500) await db.notification.createMany({ data: unique.slice(i, i + 500).map((userId) => ({ userId, type, payload: json })) });
  return unique.length;
}
