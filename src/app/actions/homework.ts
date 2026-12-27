"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffActor } from "@/lib/action-utils";
import { deleteAssignment, gradeSubmission, returnSubmission, setAssignmentStatus, submitWork, updateAssignment, createAssignment, type AssignmentInput, type HwErr } from "@/lib/homework-db";
import { HW_LIMITS } from "@/lib/homework-core";
import { getNow } from "@/lib/now";
import { fromTashkentLocal } from "@/lib/quiz-core";
import { userForAction } from "@/lib/session";

const id = z.string().min(1).max(40);
const bad: HwErr = { ok: false, code: "invalid" };
const refresh = () => revalidatePath("/", "layout");
const file = z.object({ key: z.string().min(1).max(200), name: z.string().max(300) });

const assignmentSchema = z.object({
  title: z.string().max(400), description: z.string().max(HW_LIMITS.description * 2), groupId: id,
  courseId: id.nullable(), lessonId: id.nullable(), materialId: id.nullable(),
  dueAt: z.string().max(20).nullable(), maxScore: z.number().int().min(1).max(HW_LIMITS.maxScore), allowLate: z.boolean(),
  keepAttachmentIds: z.array(id).max(30), newFiles: z.array(file).max(30),
});
function toInput(raw: unknown): AssignmentInput | null {
  const p = assignmentSchema.safeParse(raw);
  if (!p.success) return null;
  const dueAt = fromTashkentLocal(p.data.dueAt);
  if (p.data.dueAt && !dueAt) return null; // an unparsable date is an error, not "no deadline"
  return { ...p.data, dueAt };
}

export async function createAssignmentAction(raw: unknown) {
  const u = await staffActor(); const input = toInput(raw);
  if (!u || !input) return bad;
  const r = await createAssignment(u, input);
  if (r.ok) refresh();
  return r;
}
export async function updateAssignmentAction(assignmentId: unknown, raw: unknown) {
  const u = await staffActor(); const a = id.safeParse(assignmentId); const input = toInput(raw);
  if (!u || !a.success || !input) return bad;
  const r = await updateAssignment(u, a.data, input);
  if (r.ok) refresh();
  return r;
}
export async function setAssignmentStatusAction(assignmentId: unknown, status: unknown) {
  const u = await staffActor(); const a = id.safeParse(assignmentId); const s = z.enum(["DRAFT", "PUBLISHED", "CLOSED"]).safeParse(status);
  if (!u || !a.success || !s.success) return bad;
  const r = await setAssignmentStatus(u, a.data, s.data, getNow());
  if (r.ok) refresh();
  return r;
}
export async function deleteAssignmentAction(assignmentId: unknown) {
  const u = await staffActor(); const a = id.safeParse(assignmentId);
  if (!u || !a.success) return bad;
  const r = await deleteAssignment(u, a.data);
  if (r.ok) refresh();
  return r;
}
export async function gradeSubmissionAction(assignmentId: unknown, studentId: unknown, input: unknown) {
  const u = await staffActor(); const a = id.safeParse(assignmentId), s = id.safeParse(studentId);
  const p = z.object({ score: z.number().nullable(), feedback: z.string().max(HW_LIMITS.feedback * 2) }).safeParse(input);
  if (!u || !a.success || !s.success || !p.success) return bad;
  const r = await gradeSubmission(u, a.data, s.data, p.data, getNow());
  if (r.ok) refresh();
  return r;
}
export async function returnSubmissionAction(assignmentId: unknown, studentId: unknown, feedback: unknown) {
  const u = await staffActor(); const a = id.safeParse(assignmentId), s = id.safeParse(studentId), f = z.string().max(HW_LIMITS.feedback * 2).safeParse(feedback);
  if (!u || !a.success || !s.success || !f.success) return bad;
  const r = await returnSubmission(u, a.data, s.data, f.data, getNow());
  if (r.ok) refresh();
  return r;
}
export async function submitWorkAction(assignmentId: unknown, raw: unknown) {
  const u = await userForAction(["STUDENT"]); const a = id.safeParse(assignmentId);
  const p = z.object({ text: z.string().max(HW_LIMITS.text * 2), link: z.string().max(HW_LIMITS.link * 2), keepFileIds: z.array(id).max(30), newFiles: z.array(file).max(30) }).safeParse(raw);
  if (!u || !a.success || !p.success) return bad;
  const r = await submitWork(u, a.data, p.data, getNow());
  if (r.ok) refresh();
  return r;
}
