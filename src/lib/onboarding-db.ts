import "server-only";
import { db } from "./db";
import type { Answers } from "./onboarding";

export async function loadAnswers(userId: string): Promise<Answers> {
  const rows = await db.onboardingAnswer.findMany({ where: { userId } });
  const out: Answers = {};
  for (const r of rows) {
    try {
      out[r.questionKey] = JSON.parse(r.value);
    } catch {
      /* ignore corrupt row */
    }
  }
  return out;
}
