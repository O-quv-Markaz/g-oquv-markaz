"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffActor } from "@/lib/action-utils";
import * as g from "@/lib/game-db";
import { bookQuestionsSchema, competitionSchema, matchConfigSchema, questionSchema, teamsSchema } from "@/lib/game-schema";

/** Every action: signed-in ACTIVE admin / teacher, Zod-checked input, the permission check itself lives in game-db (`can("game:manage")`). */
type R = { ok: true; id?: string; created?: number; skipped?: number } | { ok: false; code: string; message?: string };
const done = <T extends { ok: boolean }>(r: T): R => { if (r.ok) revalidatePath("/", "layout"); return r as unknown as R; };
const bad: R = { ok: false, code: "invalid" };
const noAuth: R = { ok: false, code: "forbidden" };

export async function createCompetitionAction(input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = competitionSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.createCompetition(u, p.data));
}
export async function updateCompetitionAction(id: string, input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = competitionSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.updateCompetition(u, id, p.data));
}
export async function deleteCompetitionAction(id: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.deleteCompetition(u, id));
}
export async function saveTeamsAction(competitionId: string, input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = teamsSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.saveTeams(u, competitionId, p.data));
}
export async function createMatchAction(competitionId: string, input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = matchConfigSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.createMatch(u, competitionId, p.data));
}
export async function saveMatchStateAction(matchId: string, state: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return g.saveMatchState(u, matchId, state) as Promise<R>; // no revalidate: called often while playing
}
export async function finishMatchAction(matchId: string, state: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.finishMatch(u, matchId, state));
}
export async function finishCompetitionAction(id: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.finishCompetition(u, id));
}
export async function saveQuestionAction(input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = questionSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.saveQuestion(u, p.data));
}
export async function deleteQuestionAction(id: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.deleteQuestion(u, id));
}
export async function addCategoryAction(name: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.addCategory(u, z.string().max(80).parse(name ?? "")));
}
export async function generateFromBookAction(input: unknown): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = bookQuestionsSchema.safeParse(input); if (!p.success) return bad;
  return done(await g.generateFromBook(u, p.data));
}
export async function addPrizeAction(name: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.addPrize(u, z.string().max(80).parse(name ?? "")));
}
export async function removePrizeAction(id: string): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  return done(await g.removePrize(u, id));
}
export async function awardPrizeAction(competitionId: string, prizeName: string, to: { teamId?: string; studentId?: string }): Promise<R> {
  const u = await staffActor(); if (!u) return noAuth;
  const p = z.object({ prizeName: z.string().trim().min(1).max(80), to: z.object({ teamId: z.string().optional(), studentId: z.string().optional() }) }).safeParse({ prizeName, to });
  if (!p.success) return bad;
  return done(await g.awardPrize(u, competitionId, p.data.prizeName, p.data.to));
}

/** CSV import: `commit` false = only check, true = save the good rows. */
export async function importQuestionsAction(csv: string, commit: boolean): Promise<g.ImportReport> {
  const u = await staffActor(); if (!u) return { ok: false, code: "forbidden" };
  if (typeof csv !== "string") return { ok: false, code: "empty" };
  const r = await g.importQuestions(u, csv, commit === true);
  if (r.ok && r.committed) revalidatePath("/", "layout");
  return r;
}
