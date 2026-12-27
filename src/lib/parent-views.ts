import "server-only";
import { db } from "./db";
import { homeworkProgressOf, studentAssignment, studentAssignments } from "./homework-db";
import { studentAnnouncements } from "./announcement-db";
import { getStudentBilling } from "./billing-views";
import { userXp } from "./xp";

/** What the parent cabinet loads for ONE child. The caller has ALREADY checked the link with `childFor()`; these only take the child's id. */
const asStudent = (childId: string) => ({ id: childId, role: "STUDENT" as const });

export const childHomework = (childId: string, now: Date) => studentAssignments(asStudent(childId), now);
export const childHomeworkDetail = (childId: string, id: string, now: Date) => studentAssignment(asStudent(childId), id, now);
export const childAnnouncements = (childId: string, now: Date) => studentAnnouncements(asStudent(childId), now);
export const childBilling = (childId: string, now: Date) => getStudentBilling(childId, now);

export interface ChildProgress {
  xp: { level: number; totalXp: number; percent: number };
  homework: Awaited<ReturnType<typeof homeworkProgressOf>>;
  quizzes: { id: string; title: string; percent: number; passed: boolean; submittedAt: string }[];
  quizAverage: number | null;
}
/** Test results (finished attempts only), XP / level and the homework hand-in rate and average score. */
export async function childProgress(childId: string): Promise<ChildProgress> {
  const [xp, homework, attempts] = await Promise.all([
    userXp(childId), homeworkProgressOf(childId),
    db.quizAttempt.findMany({ where: { studentId: childId, status: "SUBMITTED" }, orderBy: { submittedAt: "desc" }, take: 30, select: { id: true, percent: true, passed: true, submittedAt: true, quiz: { select: { title: true } } } }),
  ]);
  const quizzes = attempts.map((a) => ({ id: a.id, title: a.quiz.title, percent: a.percent, passed: a.passed, submittedAt: (a.submittedAt ?? new Date(0)).toISOString() }));
  return { xp: { level: xp.level, totalXp: xp.totalXp, percent: xp.percent }, homework, quizzes: quizzes.slice(0, 10), quizAverage: quizzes.length ? Math.round(quizzes.reduce((s, q) => s + q.percent, 0) / quizzes.length) : null };
}
