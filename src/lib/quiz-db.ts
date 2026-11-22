import "server-only";
import { randomUUID } from "node:crypto";
import { activeGroupIds } from "./content-access";
import { db } from "./db";
import { notify } from "./notifications";
import { can } from "./permissions";
import {
  LIMITS, QUESTION_TYPES, SHOW_ANSWERS, attemptsLeft, buildOrders, canStart, deadlineFor, isLate, isPastDeadline, mayReveal, parseQuestion, questionAccuracy, reviewRow, sanitizePrompt,
  scoreAttempt, studentQuestion, validateQuestion, windowState, type Answer, type QuestionIssue, type StoredQuestion,
} from "./quiz-core";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { audit } from "./audit";
import { awardXp } from "./xp";
import { quizXp } from "./xp-core";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type QErr = { ok: false; code: "forbidden" | "notFound" | "notPublished" | "upcoming" | "closed" | "noAttemptsLeft" | "inProgress" | "invalid" | "late" | "done" | "incomplete" };

// ================================================================ staff: authoring
export interface QuestionInput { id: string; type: string; prompt: string; options: string[]; correct: number | number[] | null; acceptedAnswers: string[]; explanation: string; points: number; audioMaterialId: string | null; shareInChallenges: boolean }
export interface QuizInput {
  id: string; title: string; description: string; level: string | null; skill: string; language: string; timeLimitMinutes: number | null; passMarkPercent: number; attemptsAllowed: number | null;
  shuffleQuestions: boolean; shuffleOptions: boolean; showAnswers: string; opensAt: Date | null; closesAt: Date | null; lessonId: string | null; questions: QuestionInput[];
}

/** Loads a quiz for editing; staff only (admin all, teacher own). */
export async function quizForEditor(user: U, id: string) {
  const q = await db.quiz.findUnique({ where: { id }, include: { questions: { orderBy: { order: "asc" } }, assignments: { select: { groupId: true } } } });
  if (!q || !can(user, "quiz:edit", { createdById: q.createdById })) return null;
  return q;
}
export async function createQuiz(user: U, title: string): Promise<{ ok: true; id: string } | QErr> {
  if (!can(user, "quiz:create")) return { ok: false, code: "forbidden" };
  const t = title.trim().slice(0, LIMITS.maxTitle);
  if (!t) return { ok: false, code: "invalid" };
  const q = await db.quiz.create({ data: { title: t, createdById: user.id, searchText: normalizeSearch(t) } });
  return { ok: true, id: q.id };
}

export type SaveResult = { ok: true; issues: Record<string, QuestionIssue> } | QErr;
/** Autosave: saves settings and ALL questions. Drafts may be incomplete; the issues are returned so the editor can mark them. */
export async function saveQuiz(user: U, input: QuizInput): Promise<SaveResult> {
  const cur = await db.quiz.findUnique({ where: { id: input.id }, select: { createdById: true, status: true } });
  if (!cur || !can(user, "quiz:edit", { createdById: cur.createdById })) return { ok: false, code: "notFound" };
  const issues: Record<string, QuestionIssue> = {};
  const qs = input.questions.slice(0, LIMITS.maxQuestions).map((q, i) => {
    const type = (QUESTION_TYPES as readonly string[]).includes(q.type) ? q.type : "SINGLE";
    const row = { id: q.id, order: i, type, prompt: sanitizePrompt(q.prompt).slice(0, LIMITS.maxPrompt), options: type === "FILL_BLANK" ? [] : (type === "TRUE_FALSE" ? q.options.slice(0, 2) : q.options.slice(0, LIMITS.maxOptions)).map((o) => o.trim().slice(0, 200)), correct: type === "FILL_BLANK" ? null : q.correct,
      acceptedAnswers: type === "FILL_BLANK" ? q.acceptedAnswers.map((a) => a.trim().slice(0, 100)).filter(Boolean).slice(0, LIMITS.maxAccepted) : [], explanation: q.explanation.trim().slice(0, 1000), points: Math.min(LIMITS.maxPoints, Math.max(1, Math.round(q.points) || 1)), audioMaterialId: type === "AUDIO_SINGLE" ? q.audioMaterialId : null, shareInChallenges: !!q.shareInChallenges && (type === "SINGLE" || type === "TRUE_FALSE") };
    const issue = validateQuestion({ ...row, type: type as StoredQuestion["type"] });
    if (issue) issues[q.id] = issue;
    return row;
  });
  // audio only from materials the author may use (own or published)
  const audioIds = [...new Set(qs.map((q) => q.audioMaterialId).filter((x): x is string => !!x))];
  if (audioIds.length) {
    const ok = await db.material.findMany({ where: { id: { in: audioIds }, type: "AUDIO", OR: [{ status: "PUBLISHED" }, { createdById: user.id }] }, select: { id: true } });
    const okIds = new Set(ok.map((m) => m.id));
    for (const q of qs) if (q.audioMaterialId && !okIds.has(q.audioMaterialId)) { q.audioMaterialId = null; issues[q.id] = "audioRequired"; }
  }
  if (input.lessonId) { const l = await db.lesson.findUnique({ where: { id: input.lessonId }, select: { id: true } }); if (!l) input.lessonId = null; }
  const level = input.level && /^[ABC][12]$/.test(input.level) ? input.level : null;
  await db.$transaction(async (tx) => {
    await tx.quiz.update({ where: { id: input.id }, data: {
      title: input.title.trim().slice(0, LIMITS.maxTitle) || "Untitled", description: input.description.trim().slice(0, 1000), level, skill: /^[A-Z_]{3,20}$/.test(input.skill) ? input.skill : "GENERAL", language: ["EN", "UZ", "RU"].includes(input.language) ? input.language : "EN",
      timeLimitMinutes: input.timeLimitMinutes && input.timeLimitMinutes > 0 ? Math.min(300, Math.round(input.timeLimitMinutes)) : null, passMarkPercent: Math.min(100, Math.max(1, Math.round(input.passMarkPercent) || 60)),
      attemptsAllowed: input.attemptsAllowed === null ? null : Math.min(LIMITS.maxAttempts, Math.max(1, Math.round(input.attemptsAllowed) || 1)),
      shuffleQuestions: input.shuffleQuestions, shuffleOptions: input.shuffleOptions, showAnswers: (SHOW_ANSWERS as readonly string[]).includes(input.showAnswers) ? input.showAnswers : "AFTER_SUBMIT",
      opensAt: input.opensAt, closesAt: input.closesAt, lessonId: input.lessonId, searchText: normalizeSearch(`${input.title} ${input.description}`),
    } });
    const keep = new Set(qs.map((q) => q.id));
    await tx.quizQuestion.deleteMany({ where: { quizId: input.id, id: { notIn: [...keep] } } });
    for (const q of qs) {
      const data = { order: q.order, type: q.type, prompt: q.prompt, options: JSON.stringify(q.options), correct: JSON.stringify(q.correct), acceptedAnswers: JSON.stringify(q.acceptedAnswers), explanation: q.explanation, points: q.points, audioMaterialId: q.audioMaterialId, shareInChallenges: q.shareInChallenges };
      const exists = await tx.quizQuestion.findUnique({ where: { id: q.id }, select: { quizId: true } });
      if (exists && exists.quizId !== input.id) continue; // an id that belongs to another quiz is never touched
      if (exists) await tx.quizQuestion.update({ where: { id: q.id }, data }); else await tx.quizQuestion.create({ data: { id: q.id, quizId: input.id, ...data } });
    }
  });
  return { ok: true, issues };
}

export async function setQuizStatus(user: U, id: string, status: "DRAFT" | "PUBLISHED" | "ARCHIVED", now: Date): Promise<{ ok: true } | (QErr & { issues?: Record<string, QuestionIssue> })> {
  const q = await db.quiz.findUnique({ where: { id }, include: { questions: true, assignments: true } });
  if (!q || !can(user, "quiz:edit", { createdById: q.createdById })) return { ok: false, code: "notFound" };
  if (status === "PUBLISHED") {
    const issues: Record<string, QuestionIssue> = {};
    for (const r of q.questions) { const i = validateQuestion(parseQuestion(r)); if (i) issues[r.id] = i; }
    if (q.questions.length === 0 || Object.keys(issues).length) return { ok: false, code: "incomplete", issues };
  }
  await db.quiz.update({ where: { id }, data: { status } });
  await audit({ actorId: user.id, action: `quiz.${status.toLowerCase()}`, entityType: "Quiz", entityId: id });
  if (status === "PUBLISHED" && q.status !== "PUBLISHED") await notifyGroups(q.id, q.title, q.assignments.map((a) => a.groupId));
  return { ok: true };
}

export async function duplicateQuiz(user: U, id: string): Promise<{ ok: true; id: string } | QErr> {
  const q = await db.quiz.findUnique({ where: { id }, include: { questions: true } });
  if (!q || !can(user, "quiz:edit", { createdById: q.createdById })) return { ok: false, code: "notFound" };
  const copy = await db.quiz.create({ data: {
    title: `${q.title} (copy)`.slice(0, LIMITS.maxTitle), description: q.description, level: q.level, skill: q.skill, language: q.language, timeLimitMinutes: q.timeLimitMinutes, passMarkPercent: q.passMarkPercent, attemptsAllowed: q.attemptsAllowed,
    shuffleQuestions: q.shuffleQuestions, shuffleOptions: q.shuffleOptions, showAnswers: q.showAnswers, lessonId: q.lessonId, createdById: user.id, searchText: q.searchText,
    questions: { create: q.questions.map(({ id: _id, quizId: _q, ...r }) => r) },
  } });
  return { ok: true, id: copy.id };
}

/** Assign to groups (teacher: own groups only, admin: any) with optional open / close times. New groups' students get a notification. */
export async function assignQuiz(user: U, id: string, groupIds: string[], opensAt: Date | null, closesAt: Date | null): Promise<{ ok: true } | QErr> {
  const q = await db.quiz.findUnique({ where: { id }, include: { assignments: true } });
  if (!q || !can(user, "quiz:edit", { createdById: q.createdById })) return { ok: false, code: "notFound" };
  if (opensAt && closesAt && closesAt <= opensAt) return { ok: false, code: "invalid" };
  const groups = await db.group.findMany({ where: { id: { in: groupIds }, status: { not: "ARCHIVED" } }, select: { id: true, teacherId: true } });
  if (groups.length !== new Set(groupIds).size) return { ok: false, code: "invalid" };
  if (!can(user, "quiz:assign", { targetTeacherIds: groups.map((g) => g.teacherId) })) return { ok: false, code: "forbidden" };
  const before = new Set(q.assignments.map((a) => a.groupId));
  await db.$transaction(async (tx) => {
    await tx.quizAssignment.deleteMany({ where: { quizId: id, groupId: { notIn: groupIds } } });
    for (const g of groups) await tx.quizAssignment.upsert({ where: { quizId_groupId: { quizId: id, groupId: g.id } }, create: { quizId: id, groupId: g.id }, update: {} });
    await tx.quiz.update({ where: { id }, data: { opensAt, closesAt } });
    await audit({ actorId: user.id, action: "quiz.assign", entityType: "Quiz", entityId: id, metadata: { groupIds } }, tx);
  });
  if (q.status === "PUBLISHED") await notifyGroups(id, q.title, groups.map((g) => g.id).filter((g) => !before.has(g)));
  return { ok: true };
}
async function notifyGroups(quizId: string, title: string, groupIds: string[]) {
  if (!groupIds.length) return;
  const ids = (await db.enrollment.findMany({ where: { groupId: { in: groupIds }, status: "ACTIVE", student: { status: "ACTIVE" } }, select: { studentId: true }, distinct: ["studentId"] })).map((e) => e.studentId);
  for (const sid of ids) await notify(sid, "QUIZ_ASSIGNED", { title, id: quizId });
}

// ================================================================ staff: lists and results
export async function staffQuizzes(user: U, f: { q?: string; status?: string }) {
  const where = { ...(user.role === "ADMIN" ? {} : { createdById: user.id }), ...(f.status ? { status: f.status } : {}), ...(f.q ? { searchText: { contains: normalizeSearch(f.q) } } : {}) };
  const rows = await db.quiz.findMany({ where, orderBy: { updatedAt: "desc" }, take: 200, include: { assignments: { include: { group: { select: { name: true } } } }, attempts: { where: { status: { not: "IN_PROGRESS" } }, select: { percent: true } }, _count: { select: { questions: true } } } });
  return rows.map((q) => ({ id: q.id, title: q.title, status: q.status, level: q.level, skill: q.skill, questions: q._count.questions, groups: q.assignments.map((a) => a.group.name), attempts: q.attempts.length, avg: q.attempts.length ? Math.round(q.attempts.reduce((n, a) => n + a.percent, 0) / q.attempts.length) : null, closesAt: q.closesAt?.toISOString() ?? null }));
}

/** Students whose results this staff member may see: all (admin) or those with an enrollment in one of the teacher's own groups. */
const resultStudentFilter = (user: U) => (user.role === "ADMIN" ? {} : { student: { enrollments: { some: { group: { teacherId: user.id } } } } });

export async function quizResults(user: U, id: string) {
  const q = await db.quiz.findUnique({ where: { id }, include: { questions: { orderBy: { order: "asc" } }, assignments: { include: { group: { select: { id: true, teacherId: true } } } } } });
  if (!q) return null;
  const ownerOk = can(user, "quiz:edit", { createdById: q.createdById });
  const groupOk = q.assignments.some((a) => can(user, "quiz:results", { teacherId: a.group.teacherId }));
  if (!ownerOk && !groupOk) return null;
  const attempts = await db.quizAttempt.findMany({ where: { quizId: id, status: { not: "IN_PROGRESS" }, ...resultStudentFilter(user) }, orderBy: { submittedAt: "desc" }, include: { student: { select: { id: true, fullName: true } } } });
  const questions = q.questions.map(parseQuestion);
  const per = attempts.map((a) => {
    const orders = JSON.parse(a.optionOrders) as Record<string, number[]>, ans = JSON.parse(a.answers) as Record<string, Answer>;
    return scoreAttempt(questions, ans, orders, q.passMarkPercent).per;
  });
  const acc = questionAccuracy(per);
  const accuracy = questions.map((qq, i) => { const x = acc.get(qq.id); return { id: qq.id, n: i + 1, prompt: qq.prompt.slice(0, 120), right: x?.right ?? 0, total: x?.total ?? 0, percent: x?.total ? Math.round((x.right / x.total) * 100) : null }; }).sort((a, b) => (a.percent ?? 101) - (b.percent ?? 101));
  return {
    quiz: { id: q.id, title: q.title, passMarkPercent: q.passMarkPercent, attemptsAllowed: q.attemptsAllowed, questions: questions.length },
    attempts: attempts.map((a) => ({ id: a.id, studentId: a.student.id, student: a.student.fullName, no: a.attemptNo, score: a.score, maxScore: a.maxScore, percent: a.percent, passed: a.passed, status: a.status, seconds: a.submittedAt ? Math.max(0, Math.round((a.submittedAt.getTime() - a.startedAt.getTime()) / 1000)) : null, submittedAt: a.submittedAt?.toISOString() ?? null })),
    average: attempts.length ? Math.round(attempts.reduce((n, a) => n + a.percent, 0) / attempts.length) : null,
    passRate: attempts.length ? Math.round((attempts.filter((a) => a.passed).length / attempts.length) * 100) : null,
    accuracy,
  };
}

/** One student's attempt with their answers, for the teacher. */
export async function attemptDetail(user: U, attemptId: string) {
  const a = await db.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: { include: { questions: { orderBy: { order: "asc" } }, assignments: { include: { group: { select: { teacherId: true } } } } } }, student: { select: { id: true, fullName: true, enrollments: { select: { group: { select: { teacherId: true } } } } } } } });
  if (!a) return null;
  const teacherIds = a.student.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x);
  if (!can(user, "quiz:edit", { createdById: a.quiz.createdById }) && !can(user, "quiz:results", { groupTeacherIds: teacherIds })) return null;
  const qs = a.quiz.questions.map(parseQuestion);
  const orders = JSON.parse(a.optionOrders) as Record<string, number[]>, ans = JSON.parse(a.answers) as Record<string, Answer>;
  const r = scoreAttempt(qs, ans, orders, a.quiz.passMarkPercent);
  const order = (JSON.parse(a.questionOrder) as string[]);
  const byId = new Map(qs.map((q) => [q.id, q]));
  const rows = (order.length ? order : qs.map((q) => q.id)).map((id) => byId.get(id)).filter((x): x is StoredQuestion => !!x).map((q) => ({ ...reviewRow(q, orders[q.id], ans[q.id], r.per.find((p) => p.id === q.id)?.correct ?? false), earned: r.per.find((p) => p.id === q.id)?.earned ?? 0 }));
  return { id: a.id, student: a.student.fullName, studentId: a.student.id, quizId: a.quizId, no: a.attemptNo, percent: a.percent, score: a.score, maxScore: a.maxScore, passed: a.passed, rows };
}

/** "Allow one more attempt" (teacher: only students of their own groups; audited). */
export async function grantExtraAttempt(user: U, quizId: string, studentId: string): Promise<{ ok: true } | QErr> {
  const [q, s] = await Promise.all([
    db.quiz.findUnique({ where: { id: quizId }, select: { id: true, status: true } }),
    db.user.findUnique({ where: { id: studentId }, select: { id: true, role: true, enrollments: { select: { group: { select: { teacherId: true } } } } } }),
  ]);
  if (!q || !s || s.role !== "STUDENT") return { ok: false, code: "notFound" };
  const teacherIds = s.enrollments.map((e) => e.group.teacherId).filter((x): x is string => !!x);
  if (!can(user, "quiz:grantAttempt", { groupTeacherIds: teacherIds })) return { ok: false, code: "forbidden" };
  await db.$transaction(async (tx) => {
    await tx.quizGrant.upsert({ where: { quizId_studentId: { quizId, studentId } }, create: { quizId, studentId, extra: 1 }, update: { extra: { increment: 1 } } });
    await audit({ actorId: user.id, action: "quiz.grantAttempt", entityType: "Quiz", entityId: quizId, metadata: { studentId } }, tx);
  });
  return { ok: true };
}

// ================================================================ student
/** The quiz, if this student may take it (PUBLISHED and assigned to one of their ACTIVE groups). */
async function entitledQuiz(user: U, quizId: string) {
  const groups = await activeGroupIds(user.id);
  const q = await db.quiz.findFirst({ where: { id: quizId, assignments: { some: { groupId: { in: groups } } } }, include: { questions: { orderBy: { order: "asc" } } } });
  if (!q || !can(user, "quiz:take", { entitled: true, published: q.status === "PUBLISHED" })) return null;
  return q;
}

function finish(a: { id: string; quizId: string; studentId: string; answers: string; optionOrders: string; attemptNo: number }, questions: StoredQuestion[], passMark: number) {
  return scoreAttempt(questions, JSON.parse(a.answers) as Record<string, Answer>, JSON.parse(a.optionOrders) as Record<string, number[]>, passMark);
}
async function closeAttempt(attemptId: string, status: "SUBMITTED" | "EXPIRED", now: Date) {
  const a = await db.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: { include: { questions: true } } } });
  if (!a || a.status !== "IN_PROGRESS") return a;
  const r = finish(a, a.quiz.questions.map(parseQuestion), a.quiz.passMarkPercent);
  const upd = await db.quizAttempt.updateMany({ where: { id: attemptId, status: "IN_PROGRESS" }, data: { status, submittedAt: now, score: r.score, maxScore: r.maxScore, percent: r.percent, passed: r.passed } });
  let xp = { awarded: 0, level: 0, leveledUp: false };
  if (upd.count) {
    const earlier = await db.quizAttempt.count({ where: { quizId: a.quizId, studentId: a.studentId, status: { not: "IN_PROGRESS" }, id: { not: attemptId } } });
    if (earlier === 0) { // first completed attempt of this quiz only; the dedupe key also makes it once per quiz
      const g = await awardXp(a.studentId, "QUIZ", quizXp(r.percent), "Quiz", a.quizId, now);
      xp = { awarded: g.awarded, level: g.level, leveledUp: g.leveledUp };
      await db.quizAttempt.update({ where: { id: attemptId }, data: { xpAwarded: g.awarded } });
    }
  }
  return { ...(await db.quizAttempt.findUnique({ where: { id: attemptId } }))!, xp };
}
/** Lazy expiry: abandoned attempts past their deadline are scored with what was saved. */
export async function expireStale(studentId: string, now: Date) {
  const stale = await db.quizAttempt.findMany({ where: { studentId, status: "IN_PROGRESS", deadlineAt: { lte: now } }, select: { id: true } });
  for (const s of stale) await closeAttempt(s.id, "EXPIRED", now);
}

export async function studentQuizzes(user: U, now: Date) {
  if (!can(user, "practice:use", { id: user.id })) return null;
  await expireStale(user.id, now);
  const groups = await activeGroupIds(user.id);
  const rows = await db.quiz.findMany({ where: { status: "PUBLISHED", assignments: { some: { groupId: { in: groups } } } }, orderBy: { createdAt: "desc" }, include: { _count: { select: { questions: true } }, attempts: { where: { studentId: user.id }, orderBy: { attemptNo: "asc" } }, grants: { where: { studentId: user.id } } } });
  return rows.map((q) => {
    const done = q.attempts.filter((a) => a.status !== "IN_PROGRESS"), progress = q.attempts.find((a) => a.status === "IN_PROGRESS");
    const extra = q.grants[0]?.extra ?? 0, w = windowState(q, now);
    const best = done.reduce<number | null>((m, a) => (m === null || a.percent > m ? a.percent : m), null);
    const left = attemptsLeft(q.attemptsAllowed, q.attempts.length, extra);
    const bucket = progress ? "available" : best !== null && (left === 0 || w === "closed") ? "completed" : w === "upcoming" ? "upcoming" : w === "closed" ? "closed" : left === 0 ? "completed" : "available";
    return { id: q.id, title: q.title, description: q.description, questions: q._count.questions, timeLimitMinutes: q.timeLimitMinutes, passMarkPercent: q.passMarkPercent, opensAt: q.opensAt?.toISOString() ?? null, closesAt: q.closesAt?.toISOString() ?? null, bucket, attemptsLeft: left, inProgressId: progress?.id ?? null, best, lastAttemptId: done[done.length - 1]?.id ?? null, lessonId: q.lessonId };
  });
}

export async function startAttempt(user: U, quizId: string, now: Date): Promise<{ ok: true; attemptId: string } | QErr> {
  if (!can(user, "practice:use", { id: user.id })) return { ok: false, code: "forbidden" };
  await expireStale(user.id, now);
  const q = await entitledQuiz(user, quizId);
  if (!q) return { ok: false, code: "notFound" };
  const [attempts, grant] = await Promise.all([db.quizAttempt.findMany({ where: { quizId, studentId: user.id }, select: { id: true, status: true } }), db.quizGrant.findUnique({ where: { quizId_studentId: { quizId, studentId: user.id } } })]);
  const running = attempts.find((a) => a.status === "IN_PROGRESS");
  if (running) return { ok: true, attemptId: running.id }; // resume
  const d = canStart(q, attempts.length, grant?.extra ?? 0, now);
  if (!d.ok) return { ok: false, code: d.code === "inProgress" ? "inProgress" : d.code };
  const id = randomUUID();
  const questions = q.questions.map(parseQuestion);
  const { questionOrder, optionOrders } = buildOrders(questions, q.shuffleQuestions, q.shuffleOptions, id);
  await db.quizAttempt.create({ data: { id, quizId, studentId: user.id, attemptNo: d.attemptNo, startedAt: now, deadlineAt: deadlineFor(now, q.timeLimitMinutes, q.closesAt), questionOrder: JSON.stringify(questionOrder), optionOrders: JSON.stringify(optionOrders), maxScore: questions.reduce((n, x) => n + x.points, 0) } });
  return { ok: true, attemptId: id };
}

/** What the student sees while taking the quiz: no correct answers, no accepted answers, no explanations. */
export async function attemptView(user: U, attemptId: string, now: Date) {
  const a0 = await db.quizAttempt.findUnique({ where: { id: attemptId }, select: { studentId: true, status: true, deadlineAt: true } });
  if (!a0 || !can(user, "attempt:read", { id: a0.studentId })) return null;
  if (a0.status === "IN_PROGRESS" && isPastDeadline(a0.deadlineAt, now)) await closeAttempt(attemptId, "EXPIRED", now);
  const a = await db.quizAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { quiz: { include: { questions: true } } } });
  const qs = a.quiz.questions.map(parseQuestion), byId = new Map(qs.map((q) => [q.id, q]));
  const orders = JSON.parse(a.optionOrders) as Record<string, number[]>;
  const base = { id: a.id, quizId: a.quizId, title: a.quiz.title, status: a.status, attemptNo: a.attemptNo, timeLimitMinutes: a.quiz.timeLimitMinutes, deadlineAt: a.deadlineAt?.toISOString() ?? null, serverNow: now.getTime() };
  if (a.status === "IN_PROGRESS") {
    const order = JSON.parse(a.questionOrder) as string[];
    return { ...base, state: "taking" as const, questions: order.map((id) => byId.get(id)).filter((x): x is StoredQuestion => !!x).map((q) => studentQuestion(q, orders[q.id])), answers: JSON.parse(a.answers) as Record<string, Answer> };
  }
  const reveal = mayReveal(a.quiz.showAnswers, true, a.quiz, now);
  const r = scoreAttempt(qs, JSON.parse(a.answers) as Record<string, Answer>, orders, a.quiz.passMarkPercent);
  const order = JSON.parse(a.questionOrder) as string[], ans = JSON.parse(a.answers) as Record<string, Answer>;
  return {
    ...base, state: "done" as const, score: a.score, maxScore: a.maxScore, percent: a.percent, passed: a.passed, xpAwarded: a.xpAwarded, passMarkPercent: a.quiz.passMarkPercent, showAnswers: a.quiz.showAnswers, reveal,
    review: reveal ? order.map((id) => byId.get(id)).filter((x): x is StoredQuestion => !!x).map((q) => reviewRow(q, orders[q.id], ans[q.id], r.per.find((p) => p.id === q.id)?.correct ?? false)) : null,
  };
}

/** Autosave of one answer. After the deadline nothing is saved: the attempt is closed with what it already has. */
export async function saveAnswer(user: U, attemptId: string, questionId: string, answer: Answer, now: Date): Promise<{ ok: true } | QErr> {
  const a = await db.quizAttempt.findUnique({ where: { id: attemptId }, include: { quiz: { include: { questions: { where: { id: questionId } } } } } });
  if (!a || !can(user, "attempt:read", { id: a.studentId })) return { ok: false, code: "notFound" };
  if (a.status !== "IN_PROGRESS") return { ok: false, code: "done" };
  if (isPastDeadline(a.deadlineAt, now) && isLate(a.deadlineAt, now)) { await closeAttempt(attemptId, "EXPIRED", now); return { ok: false, code: "late" }; }
  const row = a.quiz.questions[0];
  if (!row) return { ok: false, code: "invalid" };
  const q = parseQuestion(row);
  const valid = answer === null || (q.type === "FILL_BLANK" ? typeof answer === "string" && answer.length <= 200 : q.type === "MULTIPLE" ? Array.isArray(answer) && answer.length <= q.options.length && answer.every((n) => Number.isInteger(n) && n >= 0 && n < q.options.length) : typeof answer === "number" && Number.isInteger(answer) && answer >= 0 && answer < q.options.length);
  if (!valid) return { ok: false, code: "invalid" };
  const answers = JSON.parse(a.answers) as Record<string, Answer>;
  answers[questionId] = answer;
  await db.quizAttempt.update({ where: { id: attemptId }, data: { answers: JSON.stringify(answers) } });
  return { ok: true };
}

/** Final submit. On time: scored (the optional last answers are saved first). Late: scored with what was saved, the late payload is ignored. */
export async function submitAttempt(user: U, attemptId: string, last: Record<string, Answer> | undefined, now: Date): Promise<{ ok: true; expired: boolean; xp: number; level: number; leveledUp: boolean } | QErr> {
  const a = await db.quizAttempt.findUnique({ where: { id: attemptId } });
  if (!a || !can(user, "attempt:read", { id: a.studentId })) return { ok: false, code: "notFound" };
  if (a.status !== "IN_PROGRESS") return { ok: true, expired: a.status === "EXPIRED", xp: a.xpAwarded, level: 0, leveledUp: false };
  const late = isLate(a.deadlineAt, now);
  if (!late && last) for (const [qid, ans] of Object.entries(last)) await saveAnswer(user, attemptId, qid, ans, now);
  // a submit that arrives at / after the deadline (the timer ran out) is recorded as auto-submitted (EXPIRED); only a clearly late payload is ignored
  const r = await closeAttempt(attemptId, isPastDeadline(a.deadlineAt, now) ? "EXPIRED" : "SUBMITTED", now);
  const x = (r as { xp?: { awarded: number; level: number; leveledUp: boolean } } | null)?.xp;
  return { ok: true, expired: isPastDeadline(a.deadlineAt, now), xp: x?.awarded ?? 0, level: x?.level ?? 0, leveledUp: x?.leveledUp ?? false };
}

/** Quiz linked to a lesson, if the student may take it (for the "Take the quiz" card on the lesson page). */
export async function lessonQuizzes(user: U, lessonId: string, now: Date) {
  const groups = await activeGroupIds(user.id);
  const rows = await db.quiz.findMany({ where: { lessonId, status: "PUBLISHED", assignments: { some: { groupId: { in: groups } } } }, select: { id: true, title: true, opensAt: true, closesAt: true } });
  return rows.filter((q) => windowState(q, now) === "open").map((q) => ({ id: q.id, title: q.title }));
}
