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
