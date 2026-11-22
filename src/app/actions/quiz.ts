"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffActor } from "@/lib/action-utils";
import { userForAction } from "@/lib/session";
import { assignQuiz, createQuiz, duplicateQuiz, grantExtraAttempt, saveAnswer, saveQuiz, setQuizStatus, startAttempt, submitAttempt, type QuizInput } from "@/lib/quiz-db";
import { fromTashkentLocal } from "@/lib/quiz-core";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";

const id = z.string().min(1).max(40);
const fail = (code: string, extra: Record<string, unknown> = {}) => ({ ok: false as const, code, ...extra });
const refresh = () => revalidatePath("/", "layout");

const questionSchema = z.object({
  id, type: z.string().max(20), prompt: z.string().max(4000), options: z.array(z.string().max(400)).max(12), correct: z.union([z.number().int(), z.array(z.number().int()).max(12), z.null()]),
  acceptedAnswers: z.array(z.string().max(200)).max(20), explanation: z.string().max(2000), points: z.number().int().min(1).max(50), audioMaterialId: z.string().max(40).nullable(), shareInChallenges: z.boolean(),
});
const quizSchema = z.object({
  id, title: z.string().max(200), description: z.string().max(2000), level: z.string().max(3).nullable(), skill: z.string().max(20), language: z.string().max(2), timeLimitMinutes: z.number().int().min(0).max(600).nullable(),
  passMarkPercent: z.number().int().min(1).max(100), attemptsAllowed: z.number().int().min(1).max(10).nullable(), shuffleQuestions: z.boolean(), shuffleOptions: z.boolean(), showAnswers: z.string().max(20),
  opensAt: z.string().max(20).nullable(), closesAt: z.string().max(20).nullable(), lessonId: z.string().max(40).nullable(), questions: z.array(questionSchema).max(100),
});

export async function createQuizAction(title: unknown) {
  const u = await staffActor(); const t = z.string().min(1).max(120).safeParse(title);
  if (!u || !t.success) return fail("invalid");
  const r = await createQuiz(u, t.data);
  if (r.ok) refresh();
  return r;
}
export async function saveQuizAction(input: unknown) {
  const u = await staffActor(); const p = quizSchema.safeParse(input);
  if (!u || !p.success) return fail("invalid");
  const d = p.data;
  const data: QuizInput = { ...d, opensAt: fromTashkentLocal(d.opensAt), closesAt: fromTashkentLocal(d.closesAt) };
  return saveQuiz(u, data);
}
export async function setQuizStatusAction(quizId: unknown, status: unknown) {
  const u = await staffActor(); const i = id.safeParse(quizId), s = z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]).safeParse(status);
  if (!u || !i.success || !s.success) return fail("invalid");
  const r = await setQuizStatus(u, i.data, s.data, getNow());
  if (r.ok) refresh();
  return r;
}
export async function duplicateQuizAction(quizId: unknown) {
  const u = await staffActor(); const i = id.safeParse(quizId);
  if (!u || !i.success) return fail("invalid");
  const r = await duplicateQuiz(u, i.data);
  if (r.ok) refresh();
  return r;
}
export async function assignQuizAction(input: unknown) {
  const u = await staffActor();
  const p = z.object({ id, groupIds: z.array(id).max(100), opensAt: z.string().max(20).nullable(), closesAt: z.string().max(20).nullable() }).safeParse(input);
  if (!u || !p.success) return fail("invalid");
  const r = await assignQuiz(u, p.data.id, p.data.groupIds, fromTashkentLocal(p.data.opensAt), fromTashkentLocal(p.data.closesAt));
  if (r.ok) refresh();
  return r;
}
export async function grantExtraAttemptAction(quizId: unknown, studentId: unknown) {
  const u = await staffActor(); const q = id.safeParse(quizId), s = id.safeParse(studentId);
  if (!u || !q.success || !s.success) return fail("invalid");
  const r = await grantExtraAttempt(u, q.data, s.data);
  if (r.ok) refresh();
  return r;
}

// ---- student
const student = async () => { const u = await userForAction(["STUDENT"]); return u && can(u, "practice:use", { id: u.id }) ? u : null; };
export async function startAttemptAction(quizId: unknown) {
  const u = await student(); const q = id.safeParse(quizId);
  if (!u || !q.success) return fail("invalid");
  const r = await startAttempt(u, q.data, getNow());
  if (r.ok) refresh();
  return r;
}
const answerSchema = z.union([z.number().int().min(0).max(20), z.array(z.number().int().min(0).max(20)).max(12), z.string().max(200), z.null()]);
export async function saveAnswerAction(input: unknown) {
  const u = await student(); const p = z.object({ attemptId: id, questionId: id, answer: answerSchema }).safeParse(input);
  if (!u || !p.success) return fail("invalid");
  return saveAnswer(u, p.data.attemptId, p.data.questionId, p.data.answer, getNow());
}
export async function submitAttemptAction(input: unknown) {
  const u = await student(); const p = z.object({ attemptId: id, answers: z.record(z.string().max(40), answerSchema).optional() }).safeParse(input);
  if (!u || !p.success) return fail("invalid");
  const r = await submitAttempt(u, p.data.attemptId, p.data.answers, getNow());
  if (r.ok) refresh();
  return r;
}
