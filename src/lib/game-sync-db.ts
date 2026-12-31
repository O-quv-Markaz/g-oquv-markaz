import "server-only";
import { audit } from "./audit";
import { db } from "./db";
import { checkTeams, competitionTotals, rankTeams } from "./game-core";
import { matchResults } from "./game-build";
import { pickableStudents } from "./game-db";
import { questionKey } from "./game-import";
import type { CompetitionOp, QuestionsOp, SyncOp, SyncResult } from "./game-sync-schema";
import { can } from "./permissions";

/**
 * Receives what the offline app made. Idempotent: the same client UUID twice never makes a second row. The server works out scores, places and
 * winners itself from the games' saved states; a student, a teacher outside their own competitions or a student of another teacher is refused.
 */
type U = { id: string; role: string; status?: string };
const reject = (clientId: string, code: string): SyncResult => ({ clientId, status: "rejected", code });

async function syncQuestions(u: U, op: QuestionsOp): Promise<SyncResult> {
  const have = new Set((await db.gameQuestion.findMany({ select: { level: true, text: true } })).map((q) => questionKey(q.level, q.text)));
  const ids = new Set((await db.gameQuestion.findMany({ where: { clientId: { in: op.items.map((i) => i.clientId) } }, select: { clientId: true } })).map((q) => q.clientId));
  const cats = new Map((await db.gameCategory.findMany({ select: { id: true, name: true } })).map((c) => [c.name.toLowerCase(), c.id]));
  const fresh = op.items.filter((i) => { if (ids.has(i.clientId)) return false; const k = questionKey(i.level, i.text); if (have.has(k)) return false; have.add(k); return true; });
  if (fresh.length === 0) return { clientId: op.clientId, status: "duplicate", created: 0 };
  await db.$transaction(async (tx) => {
    let order = (await tx.gameCategory.aggregate({ _max: { order: true } }))._max.order ?? 0;
    for (const i of fresh) if (!cats.has(i.category.toLowerCase())) cats.set(i.category.toLowerCase(), (await tx.gameCategory.create({ data: { name: i.category, order: ++order } })).id);
    await tx.gameQuestion.createMany({
      data: fresh.map((i) => ({ id: i.clientId, clientId: i.clientId, categoryId: cats.get(i.category.toLowerCase())!, level: i.level, difficulty: i.difficulty, points: i.points, text: i.text, answer: i.answer, options: i.options.length ? JSON.stringify(i.options) : "", createdById: u.id })),
      skipDuplicates: true,
    });
  });
  await audit({ actorId: u.id, action: "game.sync.questions", entityType: "GameQuestion", entityId: op.clientId, metadata: { created: fresh.length } });
  return { clientId: op.clientId, status: "ok", created: fresh.length };
}

async function syncCompetition(u: U, op: CompetitionOp): Promise<SyncResult> {
  const id = op.clientId;
  const existing = await db.gameCompetition.findUnique({ where: { id }, select: { createdById: true, status: true } });
  if (existing && existing.createdById !== u.id && u.role !== "ADMIN") return reject(id, "forbidden");
  if (existing?.status === "FINISHED") return { clientId: id, status: "duplicate" };
  const bad = checkTeams(op.teams.map((t) => ({ name: t.name, studentIds: t.studentIds })));
  if (bad) return reject(id, bad);
  const allowed = new Set((await pickableStudents(u)).map((s) => s.id));
  if (op.teams.some((t) => t.studentIds.some((s) => !allowed.has(s)))) return reject(id, "notTeacherStudent");
  const teamIds = new Set(op.teams.map((t) => t.clientId));
  for (const m of op.matches) {
    const cfgTeams = "teamIds" in m.config ? m.config.teamIds : [];
    if (cfgTeams.some((t) => !teamIds.has(t))) return reject(id, "invalid");
    if (JSON.stringify(m.state).length > 200_000) return reject(id, "invalid");
  }
  const members = new Set(op.teams.flatMap((t) => t.studentIds));
  if (op.awards.some((a) => !!a.teamClientId === !!a.studentId || (a.teamClientId && !teamIds.has(a.teamClientId)) || (a.studentId && !members.has(a.studentId)))) return reject(id, "invalid");

  const results = new Map<string, ReturnType<typeof matchResults>>();
  for (const m of op.matches) if (m.status === "FINISHED") results.set(m.clientId, matchResults(m.type, m.config as { teamIds?: string[] }, m.state).filter((r) => teamIds.has(r.teamId)));
  const flat = [...results.values()].flat();
  const ranked = rankTeams(competitionTotals(op.teams.map((t) => ({ id: t.clientId, startScore: t.startScore })), flat));
  const finished = op.status === "FINISHED";
  try {
    await db.$transaction(async (tx) => {
      if (existing) {
        await tx.gamePrizeAward.deleteMany({ where: { competitionId: id } });
        await tx.gameMatch.deleteMany({ where: { competitionId: id } });
        await tx.gameTeam.deleteMany({ where: { competitionId: id } });
        await tx.gameCompetition.update({ where: { id }, data: { title: op.title, date: new Date(`${op.date}T12:00:00.000Z`), description: op.description, level: op.level } });
      } else {
        await tx.gameCompetition.create({ data: { id, clientId: id, title: op.title, date: new Date(`${op.date}T12:00:00.000Z`), description: op.description, level: op.level, status: "ACTIVE", createdById: u.id } });
      }
      for (const [i, t] of op.teams.entries()) {
        const rank = ranked.find((r) => r.id === t.clientId);
        await tx.gameTeam.create({ data: { id: t.clientId, clientId: t.clientId, competitionId: id, name: t.name, color: t.color, startScore: t.startScore, order: i, sourceGroupId: t.sourceGroupId ?? null, ...(finished && { finalScore: rank?.score ?? 0, finalRank: rank?.rank ?? 1, isWinner: !!rank?.isWinner }) } });
        if (t.studentIds.length) await tx.gameTeamMember.createMany({ data: t.studentIds.map((studentId) => ({ competitionId: id, teamId: t.clientId, studentId })) });
      }
      for (const m of op.matches) {
        await tx.gameMatch.create({ data: { id: m.clientId, clientId: m.clientId, competitionId: id, type: m.type, status: m.status, config: JSON.stringify(m.config), state: JSON.stringify(m.state), order: m.order, finishedAt: m.status === "FINISHED" ? new Date() : null } });
        const rows = results.get(m.clientId) ?? [];
        if (rows.length) await tx.gameMatchResult.createMany({ data: rows.map((r) => ({ matchId: m.clientId, ...r })) });
      }
      for (const a of op.awards) await tx.gamePrizeAward.create({ data: { clientId: a.clientId, competitionId: id, prizeName: a.prizeName, teamId: a.teamClientId ?? null, studentId: a.studentId ?? null } });
      await tx.gameCompetition.update({ where: { id }, data: { status: finished ? "FINISHED" : "ACTIVE", finishedAt: finished ? new Date() : null } });
    });
  } catch {
    return reject(id, "invalid");
  }
  await audit({ actorId: u.id, action: "game.sync.competition", entityType: "GameCompetition", entityId: id, metadata: { teams: op.teams.length, matches: op.matches.length, finished } });
  return { clientId: id, status: "ok" };
}

export async function syncOps(u: U, ops: SyncOp[]): Promise<SyncResult[]> {
  const out: SyncResult[] = [];
  for (const op of ops) {
    if (!can(u, "game:manage")) { out.push(reject(op.clientId, "forbidden")); continue; }
    if (op.type === "questions") out.push(await syncQuestions(u, op));
    else if (op.type === "competition") out.push(await syncCompetition(u, op));
    else {
      const have = new Set((await db.gamePrize.findMany({ select: { name: true } })).map((p) => p.name));
      const fresh = [...new Set(op.names)].filter((n) => !have.has(n));
      if (fresh.length) await db.gamePrize.createMany({ data: fresh.map((name) => ({ name })), skipDuplicates: true });
      out.push({ clientId: op.clientId, status: fresh.length ? "ok" : "duplicate", created: fresh.length });
    }
  }
  return out;
}

/** What the offline app downloads while online: everything the teacher needs to make teams and play without the internet. */
export async function snapshotFor(u: U) {
  const { listCategories, listPrizes, pickableGroups } = await import("./game-db");
  const [categories, groups, students, prizes, questions] = await Promise.all([
    listCategories(u), pickableGroups(u), pickableStudents(u), listPrizes(u),
    db.gameQuestion.findMany({ orderBy: { createdAt: "asc" }, take: 5000, select: { id: true, categoryId: true, level: true, difficulty: true, points: true, text: true, answer: true, options: true } }),
  ]);
  return {
    at: new Date().toISOString(),
    categories: categories.map((c) => ({ id: c.id, name: c.name })),
    questions: questions.map((q) => ({ ...q, options: q.options ? (JSON.parse(q.options) as string[]) : [] })),
    groups: groups.map((g) => ({ id: g.id, name: g.name, level: g.level, studentIds: g.studentIds })),
    students: students.map((s) => ({ id: s.id, name: s.name, groupId: s.groupId, group: s.group })),
    prizes: prizes.filter((p) => p.active).map((p) => p.name),
  };
}
