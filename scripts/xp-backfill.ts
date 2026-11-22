/* Idempotent XP backfill: gives the XP for lessons that were already completed and PRESENT attendance that was already
 * recorded before XP existed. Safe to run any number of times (awardXp dedupes). Run: pnpm xp:backfill */
import { db } from "../src/lib/db";
import { attendanceEntity, awardXp } from "../src/lib/xp";
import { XP_AMOUNTS } from "../src/lib/xp-core";

async function main() {
  let lessons = 0, attendance = 0;
  const done = await db.lessonProgress.findMany({ where: { completedAt: { not: null } }, select: { studentId: true, lessonId: true, completedAt: true }, orderBy: { completedAt: "asc" } });
  for (const p of done) {
    const r = await awardXp(p.studentId, "LESSON", XP_AMOUNTS.LESSON, "Lesson", p.lessonId, p.completedAt!);
    if (r.awarded > 0) lessons++;
  }
  const present = await db.attendance.findMany({ where: { status: "PRESENT" }, select: { studentId: true, groupId: true, scheduleId: true, lessonDate: true, checkInAt: true, updatedAt: true }, orderBy: { lessonDate: "asc" } });
  for (const a of present) {
    const r = await awardXp(a.studentId, "ATTENDANCE", XP_AMOUNTS.ATTENDANCE, "Attendance", attendanceEntity(a.groupId, a.scheduleId, a.lessonDate), a.checkInAt ?? a.updatedAt);
    if (r.awarded > 0) attendance++;
  }
  console.log(`XP backfill done: ${lessons} lesson awards, ${attendance} attendance awards (already-awarded items were skipped).`);
}
main().catch((e) => { console.error(e); process.exit(1); }).finally(() => db.$disconnect());
