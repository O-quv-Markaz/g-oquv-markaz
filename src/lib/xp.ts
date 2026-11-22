import "server-only";
import { Prisma } from "@prisma/client";
import { db } from "./db";
import { clearLeaderboardCache } from "./leaderboard";
import { notify } from "./notifications";
import { clampAward, dayKeyOf, dedupeKeyFor, levelForXp, levelProgress, XP_AMOUNTS, type XpSource } from "./xp-core";

export interface AwardResult {
  /** XP actually given (0 when duplicate, capped out or invalid) */
  awarded: number;
  totalXp: number;
  level: number;
  leveledUp: boolean;
  duplicate: boolean;
}

/**
 * THE only way XP is given. Server-side only. Idempotent through the unique dedupeKey
 * (source + entity [+ day]), enforces the per-source daily cap on the Asia/Tashkent day, never negative,
 * and updates the cached UserStats (and the level-up notification) in the same transaction.
 */
export async function awardXp(userId: string, source: XpSource, amount: number, entityType: string, entityId: string, now: Date): Promise<AwardResult> {
  const dayKey = dayKeyOf(now);
  const dedupeKey = dedupeKeyFor(source, userId, entityId, dayKey);
  try {
    return await db.$transaction(async (tx) => {
      const stats = await tx.userStats.findUnique({ where: { userId } });
      const before = stats?.totalXp ?? 0;
      const none = (duplicate: boolean): AwardResult => ({ awarded: 0, totalXp: before, level: levelForXp(before), leveledUp: false, duplicate });
      if (await tx.xpEvent.findUnique({ where: { dedupeKey }, select: { id: true } })) return none(true);
      const today = await tx.xpEvent.aggregate({ where: { userId, source, dayKey }, _sum: { points: true } });
      const give = clampAward(source, amount, today._sum.points ?? 0);
      if (give <= 0) return none(false);
      await tx.xpEvent.create({ data: { userId, points: give, reason: source, source, entityType, entityId, dedupeKey, dayKey, createdAt: now } });
      const totalXp = before + give;
      const level = levelForXp(totalXp);
      const oldLevel = levelForXp(before);
      await tx.userStats.upsert({ where: { userId }, create: { userId, totalXp, level }, update: { totalXp, level } });
      await tx.user.update({ where: { id: userId }, data: { points: totalXp } });
      const leveledUp = level > oldLevel;
      if (leveledUp) await notify(userId, "LEVEL_UP", { level }, tx);
      return { awarded: give, totalXp, level, leveledUp, duplicate: false };
    }).then((r) => { if (r.awarded > 0) clearLeaderboardCache(); return r; });
  } catch (e) {
    // two requests raced for the same key: the unique index let only one through
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const s = await db.userStats.findUnique({ where: { userId } });
      return { awarded: 0, totalXp: s?.totalXp ?? 0, level: levelForXp(s?.totalXp ?? 0), leveledUp: false, duplicate: true };
    }
    throw e;
  }
}

/** Convenience wrappers so call sites never repeat amounts. */
export const awardLesson = (userId: string, lessonId: string, now: Date) => awardXp(userId, "LESSON", XP_AMOUNTS.LESSON, "Lesson", lessonId, now);
export const awardDailyGoal = (userId: string, now: Date) => awardXp(userId, "DAILY_GOAL", XP_AMOUNTS.DAILY_GOAL, "Day", dayKeyOf(now), now);
export const attendanceEntity = (groupId: string, scheduleId: string, dateKey: string) => `${groupId}:${scheduleId}:${dateKey}`;
export const awardAttendance = (studentId: string, groupId: string, scheduleId: string, dateKey: string, now: Date) =>
  awardXp(studentId, "ATTENDANCE", XP_AMOUNTS.ATTENDANCE, "Attendance", attendanceEntity(groupId, scheduleId, dateKey), now);

export async function userXp(userId: string) {
  const s = await db.userStats.findUnique({ where: { userId } });
  return levelProgress(s?.totalXp ?? 0);
}
