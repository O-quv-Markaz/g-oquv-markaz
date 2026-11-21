"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { missingRequired, parseAnswer } from "@/lib/onboarding";
import { loadAnswers } from "@/lib/onboarding-db";
import { userForAction } from "@/lib/session";

export async function saveAnswerAction(key: string, value: unknown): Promise<{ ok: boolean }> {
  const user = await userForAction(["STUDENT"]);
  if (!user) return { ok: false };
  const parsed = parseAnswer(key, value);
  if (parsed === null) return { ok: false };
  await db.onboardingAnswer.upsert({
    where: { userId_questionKey: { userId: user.id, questionKey: key } },
    create: { userId: user.id, questionKey: key, value: JSON.stringify(parsed) },
    update: { value: JSON.stringify(parsed) },
  });
  return { ok: true };
}

export async function completeOnboardingAction(): Promise<{ ok: boolean; missing?: string[] }> {
  const user = await userForAction(["STUDENT"]);
  if (!user) return { ok: false };
  const answers = await loadAnswers(user.id);
  const missing = missingRequired(answers);
  if (missing.length) return { ok: false, missing };
  if (!user.onboardingCompletedAt) {
    await db.user.update({ where: { id: user.id }, data: { onboardingCompletedAt: new Date() } });
  }
  revalidatePath("/", "layout");
  return { ok: true };
}

