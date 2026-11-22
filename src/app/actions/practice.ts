"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { answerDrill, finishDrill, reviewCard, startDrill, startFlashcards, type PErr } from "@/lib/practice-db";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { RATINGS } from "@/lib/practice-core";
import { userForAction } from "@/lib/session";

const id = z.string().min(1).max(40);
const fail = (code: PErr["code"]): PErr => ({ ok: false, code });
async function student() {
  const u = await userForAction(["STUDENT"]);
  return u && can(u, "practice:use", { id: u.id }) ? u : null;
}

export async function startFlashcardsAction(deck: unknown) {
  const u = await student(), d = z.string().min(1).max(60).safeParse(deck);
  if (!u || !d.success) return fail("invalid");
  return startFlashcards(u, await getLocale(), d.data, getNow());
}
export async function reviewCardAction(input: unknown) {
  const u = await student(), p = z.object({ id, rating: z.enum(RATINGS as [string, ...string[]]) }).safeParse(input);
  if (!u || !p.success) return fail("invalid");
  const r = await reviewCard(u, p.data.id, p.data.rating as never, await getLocale(), getNow());
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
export async function startDrillAction(mode: unknown) {
  const u = await student(), m = z.string().max(20).safeParse(mode);
  if (!u || !m.success) return fail("invalid");
  return startDrill(u, await getLocale(), m.data);
}
export async function answerDrillAction(input: unknown) {
  const u = await student(), p = z.object({ sessionId: id, index: z.number().int().min(0).max(40), answer: z.string().max(120) }).safeParse(input);
  if (!u || !p.success) return fail("invalid");
  return answerDrill(u, p.data.sessionId, p.data.index, p.data.answer, getNow());
}
export async function finishDrillAction(sessionId: unknown) {
  const u = await student(), s = id.safeParse(sessionId);
  if (!u || !s.success) return fail("invalid");
  const r = await finishDrill(u, s.data, getNow());
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
