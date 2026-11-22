"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { accessibleLesson } from "@/lib/content-access";
import { markComplete } from "@/lib/learn-views";
import { getNow } from "@/lib/now";
import { awardLesson } from "@/lib/xp";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

/** "Mark as complete": a student records their OWN progress for a lesson they may see. */
export async function completeLessonAction(lessonId: unknown): Promise<{ ok: true; done: number; total: number; percent: number; xp: number; level: number; leveledUp: boolean } | { ok: false }> {
  const user = await userForAction(["STUDENT"]);
  const id = z.string().min(1).max(40).safeParse(lessonId);
  if (!user || !id.success || !can(user, "progress:record", { id: user.id })) return { ok: false };
  if (!(await accessibleLesson(user, id.data))) return { ok: false };
  const r = await markComplete(user.id, id.data, getNow());
  const xp = await awardLesson(user.id, id.data, getNow());
  revalidatePath("/", "layout");
  return { ok: true, ...r, xp: xp.awarded, level: xp.level, leveledUp: xp.leveledUp };
}
