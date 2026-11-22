"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

export async function markNotificationReadAction(id: unknown): Promise<{ ok: boolean }> {
  const user = await userForAction();
  const parsed = z.string().min(1).max(40).safeParse(id);
  if (!user || !parsed.success || !can(user, "notification:own", { id: user.id })) return { ok: false };
  // userId in the filter: nobody can mark somebody else's notification
  await db.notification.updateMany({ where: { id: parsed.data, userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<{ ok: boolean }> {
  const user = await userForAction();
  if (!user || !can(user, "notification:own", { id: user.id })) return { ok: false };
  await db.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/", "layout");
  return { ok: true };
}
