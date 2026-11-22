import "server-only";
import { db } from "./db";
import { prefTypesFor } from "./notifications-core";

export async function loadPrefs(userId: string, role: string) {
  const stored = new Map((await db.notificationPref.findMany({ where: { userId } })).map((p) => [p.type, p]));
  return prefTypesFor(role).map((type) => ({ type, inApp: stored.get(type)?.inApp ?? true, telegram: stored.get(type)?.telegram ?? true }));
}
