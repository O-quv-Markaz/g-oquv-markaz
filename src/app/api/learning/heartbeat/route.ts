import { NextResponse } from "next/server";
import { z } from "zod";
import { accessibleLesson, accessibleMaterial } from "@/lib/content-access";
import { db } from "@/lib/db";
import { HEARTBEAT, clampHeartbeat } from "@/lib/learn-core";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { localDateKey } from "@/lib/schedule";
import { userForAction } from "@/lib/session";
import { loadAnswers } from "@/lib/onboarding-db";
import { awardDailyGoal } from "@/lib/xp";

export const dynamic = "force-dynamic";
const body = z.object({ kind: z.enum(["lesson", "material"]), id: z.string().min(1).max(40), seconds: z.number().min(0).max(600), visible: z.boolean() });
const lastBeat = new Map<string, number>(); // user -> last accepted beat (server time); single instance like the rate limiter

/**
 * Study-time heartbeat (every ~30 s while a lesson / material page is open, the tab is visible and the student is active).
 * The client claim is only a hint: the server measures the gap itself, adds at most one beat, ignores hidden tabs and caps the day.
 */
export async function POST(req: Request) {
  const user = await userForAction(["STUDENT"]);
  if (!user || !can(user, "progress:record", { id: user.id })) return NextResponse.json({ ok: false }, { status: 401 });
  if (!rateLimit(`beat:${user.id}`, 10, 60_000).ok) return NextResponse.json({ ok: false, code: "rateLimited" }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, code: "badRequest" }, { status: 400 });
  const { kind, id, seconds, visible } = parsed.data;
  if (!visible) return NextResponse.json({ ok: true, added: 0 }); // hidden tab: nothing counts

  const lesson = kind === "lesson" ? await accessibleLesson(user, id) : null;
  if (kind === "lesson" ? !lesson : !(await accessibleMaterial(user, id))) return NextResponse.json({ ok: false, code: "notFound" }, { status: 404 });

  const now = getNow();
  const today = localDateKey(now);
  const prev = lastBeat.get(user.id);
  const since = prev === undefined ? null : (now.getTime() - prev) / 1000;
  const act = await db.studyActivity.findUnique({ where: { userId_date: { userId: user.id, date: today } } });
  const add = clampHeartbeat(seconds, since, act?.seconds ?? 0);
  if (add > 0) {
    lastBeat.set(user.id, now.getTime());
    if (lastBeat.size > 5000) lastBeat.clear();
    await db.$transaction(async (tx) => {
      await tx.studyActivity.upsert({ where: { userId_date: { userId: user.id, date: today } }, create: { userId: user.id, date: today, seconds: add }, update: { seconds: { increment: add } } });
      if (lesson) await tx.lessonProgress.upsert({ where: { studentId_lessonId: { studentId: user.id, lessonId: lesson.id } }, create: { studentId: user.id, lessonId: lesson.id, secondsSpent: add, lastOpenedAt: now }, update: { secondsSpent: { increment: add }, lastOpenedAt: now } });
    });
  }
  // the moment today's studied minutes first reach the onboarding daily goal: +10 XP (once a day, deduped inside awardXp)
  let xp: { awarded: number; level: number; leveledUp: boolean } | null = null;
  const total = (act?.seconds ?? 0) + add;
  if (add > 0) {
    const goalSec = Number((await loadAnswers(user.id)).dailyGoal ?? 15) * 60;
    if ((act?.seconds ?? 0) < goalSec && total >= goalSec) {
      const r = await awardDailyGoal(user.id, now);
      if (r.awarded > 0) xp = { awarded: r.awarded, level: r.level, leveledUp: r.leveledUp };
    }
  }
  return NextResponse.json({ ok: true, added: add, secondsToday: total, interval: HEARTBEAT.intervalSec, xp });
}
