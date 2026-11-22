"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { acceptChallenge, duelResult, cancelChallenge, createChallenge, declineChallenge, duelAnswer, duelState, putDuelSettings, searchOpponents, type DuelErr } from "@/lib/duel-db";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { userForAction } from "@/lib/session";

const id = z.string().min(1).max(40);
const bad: DuelErr = { ok: false, code: "forbidden" };
async function student() { const u = await userForAction(["STUDENT"]); return u && can(u, "duel:play", { id: u.id }) ? u : null; }
const refresh = () => revalidatePath("/", "layout");

export async function searchOpponentsAction(q: unknown) {
  const u = await student(); const s = z.string().max(60).safeParse(q);
  return u && s.success ? searchOpponents(u, s.data) : [];
}
export async function createChallengeAction(input: unknown) {
  const u = await student(); const p = z.object({ opponentId: id, level: z.string().max(3).nullable().optional(), skill: z.string().max(20).nullable().optional() }).safeParse(input);
  if (!u || !p.success) return bad;
  const r = await createChallenge(u, p.data.opponentId, { level: p.data.level, skill: p.data.skill }, await getLocale(), getNow());
  if (r.ok) refresh();
  return r;
}
export async function acceptChallengeAction(cid: unknown) {
  const u = await student(); const p = id.safeParse(cid);
  if (!u || !p.success) return bad;
  const r = await acceptChallenge(u, p.data, getNow()); refresh(); return r;
}
export async function declineChallengeAction(cid: unknown) {
  const u = await student(); const p = id.safeParse(cid);
  if (!u || !p.success) return bad;
  const r = await declineChallenge(u, p.data, getNow()); refresh(); return r;
}
export async function cancelChallengeAction(cid: unknown) {
  const u = await student(); const p = id.safeParse(cid);
  if (!u || !p.success) return bad;
  const r = await cancelChallenge(u, p.data, getNow()); refresh(); return r;
}
export async function duelStateAction(cid: unknown) {
  const u = await student(); const p = id.safeParse(cid);
  if (!u || !p.success) return bad;
  return duelState(u, p.data, getNow());
}
export async function duelAnswerAction(input: unknown) {
  const u = await student(); const p = z.object({ id, index: z.number().int().min(0).max(20), key: z.string().max(40).nullable() }).safeParse(input);
  if (!u || !p.success) return bad;
  const r = await duelAnswer(u, p.data.id, p.data.index, p.data.key, getNow());
  if (r.ok && r.finished) refresh();
  return r;
}
export async function saveDuelSettingsAction(input: unknown) {
  const u = await adminActor(); const p = z.object({ duelsEnabled: z.boolean(), duelsAcrossGroups: z.boolean() }).safeParse(input);
  if (!u || !p.success || !can(u, "settings:duels")) return { ok: false as const };
  await putDuelSettings(p.data);
  return { ok: true as const };
}

/** Result / meta of a duel. The correct answers are included only once the duel is COMPLETED (both players finished). */
export async function duelResultAction(cid: unknown) {
  const u = await student(); const p = id.safeParse(cid);
  if (!u || !p.success) return null;
  return duelResult(u, p.data);
}
