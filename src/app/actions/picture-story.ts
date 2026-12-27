"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { getNow } from "@/lib/now";
import * as P from "@/lib/picture-db";
import { rateLimit } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";

const id = z.string().min(1).max(60);
const bad = { ok: false as const, code: "forbidden" as const };
const done = <T,>(r: T) => { revalidatePath("/", "layout"); return r; };

export async function createExerciseAction(sectionId: unknown) {
  const u = await adminActor(), i = id.safeParse(sectionId);
  return u && i.success ? done(await P.createExercise(u, i.data)) : bad;
}
export async function toggleItemAction(itemId: unknown, selected: unknown) {
  const u = await adminActor(), i = id.safeParse(itemId), s = z.boolean().safeParse(selected);
  return u && i.success && s.success ? P.setItemSelected(u, i.data, s.data) : bad;
}
export async function confirmSentencesAction(exerciseId: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  return u && i.success ? done(await P.confirmSentences(u, i.data)) : bad;
}
export async function makeVariantsAction(exerciseId: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  if (!u || !i.success) return bad;
  if (!rateLimit(`picture-variants:${u.id}`, 10, 10 * 60_000).ok) return { ok: false as const, code: "failed" as const, message: "rateLimited" };
  return done(await P.makeVariants(u, i.data));
}
/** One slice of picture making; the page calls it again until `stop` is "done" (or quota). */
export async function imageStepAction(exerciseId: unknown, retry: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  if (!u || !i.success) return bad;
  const r = await P.generateImagesStep(u, i.data, { retry: retry === true });
  return r;
}
export async function imageProgressAction(exerciseId: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  return u && i.success ? P.imageProgress(u, i.data) : null;
}
export async function regenerateOptionAction(optionId: unknown) {
  const u = await adminActor(), i = id.safeParse(optionId);
  if (!u || !i.success) return bad;
  if (!rateLimit(`picture-regen:${u.id}`, 40, 10 * 60_000).ok) return { ok: false as const, code: "failed" as const, message: "rateLimited" };
  return done(await P.regenerateOption(u, i.data));
}
export async function regenerateSceneAction(itemId: unknown) {
  const u = await adminActor(), i = id.safeParse(itemId);
  if (!u || !i.success) return bad;
  if (!rateLimit(`picture-regen:${u.id}`, 40, 10 * 60_000).ok) return { ok: false as const, code: "failed" as const, message: "rateLimited" };
  return done(await P.regenerateScene(u, i.data));
}
export async function editOptionAction(optionId: unknown, patch: unknown) {
  const u = await adminActor(), i = id.safeParse(optionId);
  const p = z.object({ text: z.string().max(240).optional(), imagePrompt: z.string().max(500).optional(), note: z.string().max(200).optional() }).safeParse(patch);
  return u && i.success && p.success ? done(await P.editOption(u, i.data, p.data)) : bad;
}
export async function publishAction(exerciseId: unknown, groupIds: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId), g = z.array(id).max(100).safeParse(groupIds);
  return u && i.success && g.success ? done(await P.publishExercise(u, i.data, g.data)) : bad;
}
export async function unpublishAction(exerciseId: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  return u && i.success ? done(await P.unpublishExercise(u, i.data)) : bad;
}
export async function deleteExerciseAction(exerciseId: unknown) {
  const u = await adminActor(), i = id.safeParse(exerciseId);
  return u && i.success ? done(await P.deleteExercise(u, i.data)) : bad;
}
export async function deleteBookAction(bookId: unknown) {
  const u = await adminActor(), i = id.safeParse(bookId);
  return u && i.success ? done(await P.deleteBook(u, i.data)) : bad;
}

// ---- student
export async function answerAction(attemptId: unknown, itemId: unknown, optionId: unknown) {
  const u = await userForAction(["STUDENT"]), a = id.safeParse(attemptId), it = id.safeParse(itemId), o = id.safeParse(optionId);
  if (!u || !a.success || !it.success || !o.success) return bad;
  if (!rateLimit(`picture-answer:${u.id}`, 120, 60_000).ok) return { ok: false as const, code: "invalid" as const };
  return P.answerItem(u, a.data, it.data, o.data, getNow());
}
export async function restartAction(exerciseId: unknown) {
  const u = await userForAction(["STUDENT"]), i = id.safeParse(exerciseId);
  if (!u || !i.success) return bad;
  const r = await P.playView(u, i.data, getNow(), { newAttempt: true });
  revalidatePath("/", "layout");
  return r.ok ? { ok: true as const } : r;
}
