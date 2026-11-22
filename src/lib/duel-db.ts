import "server-only";
import { activeGroupIds } from "./content-access";
import { db } from "./db";
import {
  DUEL, LIMIT_MS, buildDuelSet, checkNewChallenge, decide, duelXpAllowed, expiresAtFor, headToHead, isExpired, judgeAnswer, opponentVisible, outcomeFor,
  parseSet, tally, timedOut, remainingMs, toPlayerQuestion, type DuelSet, type PlayerQuestion, type RunAnswer,
} from "./duel-core";
import { notify } from "./notifications";
import { can } from "./permissions";
import { visibleWords } from "./practice";
import { parseQuestion } from "./quiz-core";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { awardXp } from "./xp";
import { dayKeyOf, duelXp, levelForXp, publicName } from "./xp-core";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type DuelErr = { ok: false; code: "forbidden" | "notFound" | "disabled" | "self" | "tooManyOpen" | "pairPending" | "notActive" | "notAllowed" | "notEnoughQuestions" | "expired" | "badState" | "tooLate" };

// ---------------------------------------------------------------- settings
export async function duelSettings() {
  const rows = await db.setting.findMany({ where: { key: { in: ["duelsEnabled", "duelsAcrossGroups"] } } });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  return { duelsEnabled: m.get("duelsEnabled") !== "false", duelsAcrossGroups: m.get("duelsAcrossGroups") !== "false" };
}
export async function putDuelSettings(s: { duelsEnabled: boolean; duelsAcrossGroups: boolean }) {
  await db.$transaction(Object.entries(s).map(([key, v]) => db.setting.upsert({ where: { key }, create: { key, value: String(v) }, update: { value: String(v) } })));
}

const nameOf = (u: { fullName: string }) => publicName(u.fullName);
const runAnswers = (raw: string) => { try { return JSON.parse(raw) as Record<string, RunAnswer>; } catch { return {}; } };
const finishedAnswers = (a: Record<string, RunAnswer>) => Object.fromEntries(Object.entries(a).filter(([, v]) => v.answeredAt !== null));

// ---------------------------------------------------------------- expiry (lazy on read, and from /api/cron/finalize)
export async function expireChallenges(now: Date): Promise<number> {
  const stale = await db.challenge.findMany({ where: { status: "PENDING", expiresAt: { lte: now } }, include: { challenger: { select: { id: true, fullName: true } }, opponent: { select: { id: true, fullName: true } } } });
  let n = 0;
  for (const c of stale) {
    const r = await db.challenge.updateMany({ where: { id: c.id, status: "PENDING" }, data: { status: "EXPIRED", completedAt: now } });
    if (r.count === 0) continue; // somebody completed it in the meantime
    n++;
    await notify(c.challengerId, "CHALLENGE_EXPIRED", { name: nameOf(c.opponent), id: c.id });
    await notify(c.opponentId, "CHALLENGE_EXPIRED", { name: nameOf(c.challenger), id: c.id });
  }
  return n;
}

// ---------------------------------------------------------------- opponent search
export async function searchOpponents(user: U, q: string) {
  if (!can(user, "duel:play", { id: user.id })) return [];
  const [mine, settings] = await Promise.all([activeGroupIds(user.id), duelSettings()]);
  if (!settings.duelsEnabled) return [];
  const term = normalizeSearch(q).slice(0, 40);
  const people = await db.user.findMany({
    where: { role: "STUDENT", status: "ACTIVE", id: { not: user.id }, onboardingCompletedAt: { not: null }, ...(term ? { nameSearch: { contains: term } } : {}) },
    select: { id: true, fullName: true, avatarUrl: true, leaderboardVisible: true, stats: { select: { totalXp: true } }, enrollments: { where: { status: "ACTIVE" }, select: { groupId: true } } },
    orderBy: { fullName: "asc" }, take: 80,
  });
  return people
    .map((p) => ({ p, shared: p.enrollments.some((e) => mine.includes(e.groupId)) }))
    .filter(({ p, shared }) => opponentVisible({ sharedGroup: shared, leaderboardVisible: p.leaderboardVisible }, settings.duelsAcrossGroups))
    .sort((a, b) => Number(b.shared) - Number(a.shared))
    .slice(0, 12)
    .map(({ p, shared }) => ({ id: p.id, name: nameOf(p), avatarUrl: p.avatarUrl, level: levelForXp(p.stats?.totalXp ?? 0), sameGroup: shared }));
}

// ---------------------------------------------------------------- challenge lifecycle
export async function createChallenge(user: U, opponentId: string, opts: { level?: string | null; skill?: string | null }, locale: string, now: Date): Promise<{ ok: true; id: string } | DuelErr> {
  if (!can(user, "duel:play", { id: user.id })) return { ok: false, code: "forbidden" };
  await expireChallenges(now);
  const [settings, opp, mine] = await Promise.all([duelSettings(), db.user.findUnique({ where: { id: opponentId }, select: { id: true, role: true, status: true, fullName: true, leaderboardVisible: true } }), activeGroupIds(user.id)]);
  if (!opp || opp.role !== "STUDENT") return { ok: false, code: "notFound" };
  const oppGroups = await activeGroupIds(opp.id);
  const shared = oppGroups.some((g) => mine.includes(g));
  const [openOutgoing, pair] = await Promise.all([
    db.challenge.count({ where: { challengerId: user.id, status: "PENDING" } }),
    db.challenge.count({ where: { status: "PENDING", OR: [{ challengerId: user.id, opponentId }, { challengerId: opponentId, opponentId: user.id }] } }),
  ]);
  const issue = checkNewChallenge({ challengerId: user.id, opponentId, openOutgoing, pairPending: pair > 0, duelsEnabled: settings.duelsEnabled, opponentActive: opp.status === "ACTIVE", opponentAllowed: opponentVisible({ sharedGroup: shared, leaderboardVisible: opp.leaderboardVisible }, settings.duelsAcrossGroups) });
  if (issue) return { ok: false, code: issue };

  const level = opts.level && /^[ABC][12]$/.test(opts.level) ? opts.level : null;
  const skill = opts.skill && /^[A-Z_]{3,20}$/.test(opts.skill) ? opts.skill : null;
  const [w1, w2] = await Promise.all([visibleWords(user, locale), visibleWords({ id: opp.id, role: "STUDENT" }, locale)]);
  const byId = new Map([...w1, ...w2].map((w) => [w.id, w]));
  const vocab = skill && skill !== "VOCABULARY" ? [] : [...byId.values()].filter((w) => !level || w.level === level).map((w) => ({ id: w.id, word: w.word, translation: w.translation, example: w.example, level: w.level }));
  const rows = await db.quizQuestion.findMany({ where: { shareInChallenges: true, quiz: { status: "PUBLISHED", ...(level ? { level } : {}), ...(skill ? { skill } : {}) } }, take: 200 });
  const set = buildDuelSet(vocab, rows.map(parseQuestion));
  if (!set) return { ok: false, code: "notEnoughQuestions" };
  const c = await db.$transaction(async (tx) => {
    const ch = await tx.challenge.create({ data: { challengerId: user.id, opponentId, level, skill, questionSet: JSON.stringify(set), expiresAt: expiresAtFor(now), createdAt: now } });
    await tx.challengeRun.create({ data: { challengeId: ch.id, playerId: user.id, startedAt: now } }); // the challenger plays immediately
    return ch;
  });
  const me = await db.user.findUnique({ where: { id: user.id }, select: { fullName: true } });
  await notify(opponentId, "CHALLENGE_RECEIVED", { name: nameOf(me!), id: c.id });
  return { ok: true, id: c.id };
}

async function loadParticipant(user: U, id: string) {
  const c = await db.challenge.findUnique({ where: { id }, include: { runs: true, challenger: { select: { id: true, fullName: true, avatarUrl: true, stats: { select: { totalXp: true } } } }, opponent: { select: { id: true, fullName: true, avatarUrl: true, stats: { select: { totalXp: true } } } } } });
  if (!c || !can(user, "duel:read", { memberIds: [c.challengerId, c.opponentId] })) return null; // not a player: same answer as "does not exist"
  return c;
}

export async function acceptChallenge(user: U, id: string, now: Date): Promise<{ ok: true } | DuelErr> {
  await expireChallenges(now);
  const c = await loadParticipant(user, id);
  if (!c || c.opponentId !== user.id || !can(user, "duel:play", { id: user.id })) return { ok: false, code: "notFound" };
  if (c.status === "EXPIRED") return { ok: false, code: "expired" };
  if (c.status !== "PENDING" || isExpired(c, now)) return { ok: false, code: "badState" };
  if (!(await duelSettings()).duelsEnabled) return { ok: false, code: "disabled" };
  await db.challengeRun.upsert({ where: { challengeId_playerId: { challengeId: id, playerId: user.id } }, create: { challengeId: id, playerId: user.id, startedAt: now }, update: {} });
  return { ok: true };
}
export async function declineChallenge(user: U, id: string, now: Date): Promise<{ ok: true } | DuelErr> {
  const c = await loadParticipant(user, id);
  if (!c || c.opponentId !== user.id) return { ok: false, code: "notFound" };
  if (c.status !== "PENDING" || c.runs.some((r) => r.playerId === user.id)) return { ok: false, code: "badState" };
  await db.challenge.update({ where: { id }, data: { status: "DECLINED", completedAt: now } });
  await notify(c.challengerId, "CHALLENGE_DECLINED", { name: nameOf(c.opponent), id });
  return { ok: true };
}
export async function cancelChallenge(user: U, id: string, now: Date): Promise<{ ok: true } | DuelErr> {
  const c = await loadParticipant(user, id);
  if (!c || c.challengerId !== user.id) return { ok: false, code: "notFound" };
  if (c.status !== "PENDING" || c.runs.some((r) => r.playerId === c.opponentId)) return { ok: false, code: "badState" };
  await db.challenge.update({ where: { id }, data: { status: "CANCELLED", completedAt: now } });
  return { ok: true };
}

// ---------------------------------------------------------------- playing
export type PlayState =
  | { phase: "lobby"; role: "opponent" | "challenger" }
  | { phase: "play"; question: PlayerQuestion; total: number; remainingMs: number; serverNow: number }
  | { phase: "waiting"; score: number; total: number }
  | { phase: "closed"; status: string };

/** Moves the run forward over timed-out questions and returns the one to show now (recording when it was first shown). */
async function currentQuestion(runId: string, set: DuelSet, now: number) {
  const run = await db.challengeRun.findUniqueOrThrow({ where: { id: runId } });
  const answers = runAnswers(run.answers);
  let idx = Object.values(answers).filter((a) => a.answeredAt !== null).length;
  let changed = false;
  while (idx < set.questions.length) {
    const a = answers[String(idx)];
    if (a && a.answeredAt === null && timedOut(a.shownAt, now)) { answers[String(idx)] = { shownAt: a.shownAt, answeredAt: a.shownAt + LIMIT_MS, key: null, ok: false, ms: LIMIT_MS }; idx++; changed = true; continue; }
    if (!a) { answers[String(idx)] = { shownAt: now, answeredAt: null, key: null, ok: false, ms: 0 }; changed = true; }
    break;
  }
  if (changed) await db.challengeRun.update({ where: { id: runId }, data: { answers: JSON.stringify(answers) } });
  return { run, answers, idx };
}

export async function duelState(user: U, id: string, now: Date): Promise<{ ok: true; state: PlayState } | DuelErr> {
  await expireChallenges(now);
  const c = await loadParticipant(user, id);
  if (!c || !can(user, "duel:play", { id: user.id })) return { ok: false, code: "notFound" };
  if (c.status !== "PENDING") return { ok: true, state: { phase: "closed", status: c.status } };
  const mine = c.runs.find((r) => r.playerId === user.id);
  if (!mine) return { ok: true, state: { phase: "lobby", role: c.opponentId === user.id ? "opponent" : "challenger" } };
  if (mine.status === "FINISHED") return { ok: true, state: { phase: "waiting", score: mine.score, total: DUEL.questions } };
  const set = parseSet(c.questionSet);
  const { answers, idx } = await currentQuestion(mine.id, set, now.getTime());
  if (idx >= set.questions.length) { await finishRun(mine.id, c.id, user.id, now); return duelState(user, id, now); }
  const shown = answers[String(idx)]!;
  return { ok: true, state: { phase: "play", question: toPlayerQuestion(set.questions[idx]!, idx), total: set.questions.length, remainingMs: remainingMs(shown.shownAt, now.getTime()), serverNow: now.getTime() } };
}

/** Records one answer. The player learns only right / wrong; the correct option stays on the server until the duel is completed. */
export async function duelAnswer(user: U, id: string, index: number, key: string | null, now: Date): Promise<{ ok: true; correct: boolean; finished: boolean; xp: number; level: number; leveledUp: boolean } | DuelErr> {
  await expireChallenges(now);
  const c = await loadParticipant(user, id);
  if (!c || !can(user, "duel:play", { id: user.id })) return { ok: false, code: "notFound" };
  if (c.status !== "PENDING") return { ok: false, code: "badState" };
  const mine = c.runs.find((r) => r.playerId === user.id);
  if (!mine || mine.status !== "IN_PROGRESS") return { ok: false, code: "badState" };
  const set = parseSet(c.questionSet);
  const { answers, idx } = await currentQuestion(mine.id, set, now.getTime());
  if (idx >= set.questions.length) { await finishRun(mine.id, c.id, user.id, now); return { ok: true, correct: false, finished: true, xp: 0, level: 0, leveledUp: false }; }
  // an answer that arrives after its question already timed out is simply wrong (late = wrong); it reveals nothing
  if (Number.isInteger(index) && index >= 0 && index < idx) return { ok: true, correct: false, finished: false, xp: 0, level: 0, leveledUp: false };
  if (index !== idx) return { ok: false, code: "badState" }; // only the question that is currently shown can be answered
  const shown = answers[String(idx)]!;
  if (shown.answeredAt !== null) return { ok: false, code: "badState" };
  const q = set.questions[idx]!;
  const valid = key !== null && q.options.some((o) => o.key === key) ? key : null;
  const judged = judgeAnswer(shown.shownAt, now.getTime(), valid, q.correctKey);
  answers[String(idx)] = judged;
  await db.challengeRun.update({ where: { id: mine.id }, data: { answers: JSON.stringify(answers) } });
  const finished = idx + 1 >= set.questions.length;
  let r = { xp: 0, level: 0, leveledUp: false };
  if (finished) r = await finishRun(mine.id, c.id, user.id, now);
  return { ok: true, correct: judged.ok, finished, ...r };
}

/** Closes my run; when both runs are finished the duel is completed: winner, XP (anti-farming), notifications. */
async function finishRun(runId: string, challengeId: string, playerId: string, now: Date) {
  const run = await db.challengeRun.findUniqueOrThrow({ where: { id: runId } });
  if (run.status === "FINISHED") return { xp: run.xpAwarded, level: 0, leveledUp: false };
  const t = tally(finishedAnswers(runAnswers(run.answers)));
  const upd = await db.challengeRun.updateMany({ where: { id: runId, status: "IN_PROGRESS" }, data: { status: "FINISHED", finishedAt: now, score: t.score, totalMs: t.totalMs } });
  if (upd.count === 0) return { xp: 0, level: 0, leveledUp: false };
  const c = await db.challenge.findUniqueOrThrow({ where: { id: challengeId }, include: { runs: true, challenger: { select: { id: true, fullName: true } }, opponent: { select: { id: true, fullName: true } } } });
  const [a, b] = c.runs.map((r) => ({ playerId: r.playerId, score: r.playerId === playerId ? t.score : r.score, totalMs: r.playerId === playerId ? t.totalMs : r.totalMs, status: r.playerId === playerId ? "FINISHED" : r.status }));
  if (c.runs.length < 2 || a!.status !== "FINISHED" || b!.status !== "FINISHED" || c.status !== "PENDING") return { xp: 0, level: 0, leveledUp: false };
  const result = decide(a!, b!);
  const done = await db.challenge.updateMany({ where: { id: challengeId, status: "PENDING" }, data: { status: "COMPLETED", winnerId: result.winnerId, draw: result.draw, completedAt: now } });
  if (done.count === 0) return { xp: 0, level: 0, leveledUp: false };
  const dayStart = new Date(`${dayKeyOf(now)}T00:00:00+05:00`);
  let mineOut = { xp: 0, level: 0, leveledUp: false };
  for (const [p, other, otherName] of [[c.challengerId, c.opponentId, c.opponent], [c.opponentId, c.challengerId, c.challenger]] as const) {
    const earlier = await db.challenge.count({ where: { id: { not: challengeId }, status: "COMPLETED", completedAt: { gte: dayStart }, OR: [{ challengerId: p, opponentId: other }, { challengerId: other, opponentId: p }], runs: { some: { playerId: p, xpAwarded: { gt: 0 } } } } });
    const outcome = outcomeFor(p, result);
    const res = duelXpAllowed(earlier) ? await awardXp(p, "DUEL", duelXp(outcome), "Challenge", challengeId, now) : { awarded: 0, level: 0, leveledUp: false };
    await db.challengeRun.updateMany({ where: { challengeId, playerId: p }, data: { xpAwarded: res.awarded } });
    const you = p === a!.playerId ? a! : b!, them = p === a!.playerId ? b! : a!;
    await notify(p, "CHALLENGE_RESULT", { id: challengeId, name: nameOf(otherName), outcome, you: you.score, them: them.score, xp: res.awarded });
    if (p === playerId) mineOut = { xp: res.awarded, level: res.level, leveledUp: res.leveledUp };
  }
  return mineOut;
}

// ---------------------------------------------------------------- results (only when COMPLETED)
export async function duelResult(user: U, id: string) {
  const c = await loadParticipant(user, id);
  if (!c || !can(user, "duel:play", { id: user.id })) return null;
  const me = c.runs.find((r) => r.playerId === user.id), them = c.runs.find((r) => r.playerId !== user.id);
  const meUser = c.challengerId === user.id ? c.challenger : c.opponent, oppUser = c.challengerId === user.id ? c.opponent : c.challenger;
  const base = {
    id: c.id, status: c.status, challengerIsMe: c.challengerId === user.id, expiresAt: c.expiresAt.toISOString(),
    me: { id: meUser.id, name: nameOf(meUser), avatarUrl: meUser.avatarUrl }, opponent: { id: oppUser.id, name: nameOf(oppUser), avatarUrl: oppUser.avatarUrl },
    myRun: me ? { status: me.status, score: me.score } : null,
  };
  if (c.status !== "COMPLETED") return { ...base, completed: false as const };
  const set = parseSet(c.questionSet);
  const mine = runAnswers(me?.answers ?? "{}"), theirs = runAnswers(them?.answers ?? "{}");
  const result = { winnerId: c.winnerId, draw: c.draw };
  return {
    ...base, completed: true as const, outcome: outcomeFor(user.id, result),
    you: { score: me?.score ?? 0, totalMs: me?.totalMs ?? 0, xp: me?.xpAwarded ?? 0 }, them: { score: them?.score ?? 0, totalMs: them?.totalMs ?? 0 },
    // the correct option is revealed only here, after BOTH players finished
    questions: set.questions.map((q, i) => ({ prompt: q.prompt, options: q.options, correctKey: q.correctKey, myKey: mine[String(i)]?.key ?? null, myOk: !!mine[String(i)]?.ok, theirKey: theirs[String(i)]?.key ?? null, theirOk: !!theirs[String(i)]?.ok })),
  };
}

// ---------------------------------------------------------------- lists
export async function listDuels(user: U, now: Date) {
  await expireChallenges(now);
  if (!can(user, "duel:play", { id: user.id })) return null;
  const rows = await db.challenge.findMany({
    where: { OR: [{ challengerId: user.id }, { opponentId: user.id }] }, orderBy: { createdAt: "desc" }, take: 80,
    include: { runs: { select: { playerId: true, status: true, score: true } }, challenger: { select: { id: true, fullName: true, avatarUrl: true } }, opponent: { select: { id: true, fullName: true, avatarUrl: true } } },
  });
  const view = (c: (typeof rows)[number]) => {
    const other = c.challengerId === user.id ? c.opponent : c.challenger;
    const myRun = c.runs.find((r) => r.playerId === user.id);
    return { id: c.id, status: c.status, other: { id: other.id, name: nameOf(other), avatarUrl: other.avatarUrl }, mine: c.challengerId === user.id, myRunStatus: myRun?.status ?? null, expiresAt: c.expiresAt.toISOString(), createdAt: c.createdAt.toISOString(), outcome: c.status === "COMPLETED" ? outcomeFor(user.id, { winnerId: c.winnerId, draw: c.draw }) : null, myScore: myRun?.score ?? null, theirScore: c.status === "COMPLETED" ? c.runs.find((r) => r.playerId !== user.id)?.score ?? null : null, winnerId: c.winnerId, draw: c.draw };
  };
  const all = rows.map(view);
  const completed = rows.filter((c) => c.status === "COMPLETED");
  const h2h = new Map<string, { name: string; wins: number; losses: number; draws: number }>();
  for (const c of completed) {
    const o = c.challengerId === user.id ? c.opponent : c.challenger;
    h2h.set(o.id, { name: nameOf(o), ...headToHead(completed.filter((x) => (x.challengerId === o.id || x.opponentId === o.id)), user.id) });
  }
  const won = await db.challenge.count({ where: { winnerId: user.id, status: "COMPLETED" } });
  return {
    incoming: all.filter((c) => c.status === "PENDING" && !c.mine && c.myRunStatus === null),
    playing: all.filter((c) => c.status === "PENDING" && c.myRunStatus === "IN_PROGRESS"),
    waiting: all.filter((c) => c.status === "PENDING" && c.myRunStatus === "FINISHED"),
    history: all.filter((c) => c.status !== "PENDING").slice(0, 20),
    head2head: [...h2h.values()].sort((a, b) => b.wins + b.losses + b.draws - (a.wins + a.losses + a.draws)).slice(0, 8),
    won,
  };
}
