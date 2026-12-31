import "server-only";
import { audit } from "./audit";
import { db } from "./db";
import {
  LEVELS, blankOut, buildBoard, checkTeams, competitionTotals, newRace, newTug, pickQueue, placePoints, questionsFromWords, raceStandings, rankTeams,
  splitRandom, type JeopardyState, type RaceState, type TugState,
} from "./game-core";
import type { MatchConfig } from "./game-schema";
import { parseQuestions, questionKey, type ImportIssue, type ParsedImport } from "./game-import";
import { can } from "./permissions";
import { splitSentences } from "./picture-core";

/**
 * Sunday competitions, database side. Admin and teachers manage (a teacher: only competitions they created and students of their own groups).
 * A student reads FINISHED results only: no function returns questions or answers to anyone but staff.
 */
type U = { id: string; role: string; status?: string };
export type Code = "forbidden" | "notFound" | "invalid" | "locked" | "notEnoughCategories" | "notEnoughQuestions" | "tooFewTeams" | "tooManyTeams" | "duplicateStudent" | "emptyName" | "duplicateName" | "noWords" | "exists" | "notTeacherStudent" | "needTeams";
export type Err = { ok: false; code: Code; message?: string };
const fail = (code: Code, message?: string): Err => ({ ok: false, code, message });
const manage = (u: U, createdById?: string) => can(u, "game:manage", createdById ? { createdById } : {});
const parse = <T>(s: string, fallback: T): T => { try { return JSON.parse(s) as T; } catch { return fallback; } };
const day = (s: string) => new Date(`${s}T12:00:00.000Z`);

// ───────── categories and questions ─────────

export async function listCategories(u: U) {
  if (!manage(u)) return [];
  return db.gameCategory.findMany({ orderBy: [{ order: "asc" }, { name: "asc" }], select: { id: true, name: true, builtIn: true, _count: { select: { questions: true } } } });
}

export async function addCategory(u: U, name: string) {
  if (!manage(u)) return fail("forbidden");
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean || clean.length > 40) return fail("invalid");
  const dup = await db.gameCategory.findFirst({ where: { name: { equals: clean, mode: "insensitive" } } });
  if (dup) return fail("exists");
  const max = await db.gameCategory.aggregate({ _max: { order: true } });
  const c = await db.gameCategory.create({ data: { name: clean, order: (max._max.order ?? 0) + 1 } });
  await audit({ actorId: u.id, action: "game.category.add", entityType: "GameCategory", entityId: c.id, metadata: { name: clean } });
  return { ok: true as const, id: c.id };
}

export async function listQuestions(u: U, f: { level?: string; categoryId?: string } = {}) {
  if (!manage(u)) return [];
  return db.gameQuestion.findMany({
    where: { ...(f.level && { level: f.level }), ...(f.categoryId && { categoryId: f.categoryId }) },
    orderBy: [{ categoryId: "asc" }, { points: "asc" }, { createdAt: "desc" }], take: 500,
    select: { id: true, categoryId: true, level: true, difficulty: true, points: true, text: true, answer: true, options: true, kind: true, category: { select: { name: true } } },
  });
}

export async function saveQuestion(u: U, q: { id?: string; categoryId: string; level: string; difficulty: number; points: number; text: string; answer: string }) {
  if (!manage(u)) return fail("forbidden");
  if (!(await db.gameCategory.findUnique({ where: { id: q.categoryId }, select: { id: true } }))) return fail("notFound");
  const data = { categoryId: q.categoryId, level: q.level, difficulty: q.difficulty, points: q.points, text: q.text.trim(), answer: q.answer.trim() };
  if (q.id) {
    const old = await db.gameQuestion.findUnique({ where: { id: q.id }, select: { createdById: true } });
    if (!old) return fail("notFound");
    if (!manage(u, old.createdById)) return fail("forbidden");
    await db.gameQuestion.update({ where: { id: q.id }, data });
    await audit({ actorId: u.id, action: "game.question.update", entityType: "GameQuestion", entityId: q.id });
    return { ok: true as const, id: q.id };
  }
  const r = await db.gameQuestion.create({ data: { ...data, createdById: u.id } });
  await audit({ actorId: u.id, action: "game.question.create", entityType: "GameQuestion", entityId: r.id });
  return { ok: true as const, id: r.id };
}

export async function deleteQuestion(u: U, id: string) {
  const q = await db.gameQuestion.findUnique({ where: { id }, select: { createdById: true } });
  if (!q) return fail("notFound");
  if (!manage(u, q.createdById)) return fail("forbidden");
  await db.gameQuestion.delete({ where: { id } });
  await audit({ actorId: u.id, action: "game.question.delete", entityType: "GameQuestion", entityId: id });
  return { ok: true as const };
}

/** Books with their unit numbers (titles and numbers only: never the book text). */
export async function gameBooks(u: U) {
  if (!manage(u)) return [];
  const books = await db.pictureBook.findMany({ orderBy: { createdAt: "desc" }, select: { id: true, title: true, number: true, sections: { orderBy: { unit: "asc" }, select: { unit: true, _count: { select: { words: true } } } } } });
  return books.map((b) => ({ id: b.id, title: b.title, number: b.number, units: b.sections.filter((s) => s._count.words > 0).map((s) => s.unit) }));
}

/** Makes questions from the word lists of units from..to of a book. Re-running adds only what is not there yet. */
export async function generateFromBook(u: U, o: { bookId: string; levelFrom: number; levelTo: number; level: string; categoryId: string }) {
  if (!manage(u)) return fail("forbidden");
  if (o.levelTo < o.levelFrom) return fail("invalid");
  if (!(await db.gameCategory.findUnique({ where: { id: o.categoryId }, select: { id: true } }))) return fail("notFound");
  const sections = await db.bookSection.findMany({
    where: { bookId: o.bookId, unit: { gte: o.levelFrom, lte: o.levelTo } }, orderBy: { unit: "asc" },
    select: { unit: true, storyText: true, storyMarks: true, words: { orderBy: { order: "asc" }, select: { id: true, word: true, phonetic: true, pos: true } } },
  });
  if (sections.every((s) => s.words.length === 0)) return fail("noWords");
  let created = 0, skipped = 0;
  for (const s of sections) {
    const marks = parse<{ text?: string }[]>(s.storyMarks || "[]", []).map((m) => m.text ?? "").filter(Boolean);
    const sentences = marks.length ? marks : splitSentences(s.storyText).map((x) => x.text);
    const made = questionsFromWords(o.bookId, s.unit, s.words, (w) => {
      for (const x of sentences) { const b = blankOut(x, w); if (b && x.length < 200) return b; }
      return null;
    });
    for (const m of made) {
      const exists = await db.gameQuestion.findUnique({ where: { sourceKey: m.sourceKey }, select: { id: true } });
      if (exists) { skipped++; continue; }
      await db.gameQuestion.create({ data: { categoryId: o.categoryId, level: o.level, difficulty: m.difficulty, points: m.points, text: m.text, answer: m.answer, kind: m.kind, bookId: o.bookId, unit: s.unit, sourceKey: m.sourceKey, createdById: u.id } });
      created++;
    }
  }
  await audit({ actorId: u.id, action: "game.question.fromBook", entityType: "PictureBook", entityId: o.bookId, metadata: { from: o.levelFrom, to: o.levelTo, created, skipped } });
  return { ok: true as const, created, skipped };
}

export type ImportReport =
  | { ok: false; code: "forbidden" | "empty" | "missingHeader" | "tooLarge" | "tooManyRows"; missing?: string[] }
  | { ok: true; committed: boolean; total: number; valid: number; created: number; duplicates: { line: number; text: string }[]; errors: ImportIssue[]; newCategories: string[] };

/**
 * CSV import. `commit: false` only checks (what would happen); `commit: true` saves the good rows and skips the bad ones.
 * The same question (text + level) is never added twice; a category that is not in the bank is created.
 */
export async function importQuestions(u: U, csv: string, commit: boolean): Promise<ImportReport> {
  if (!manage(u)) return { ok: false, code: "forbidden" };
  const p: ParsedImport = parseQuestions(csv);
  if (!p.ok) return p;
  const levels = [...new Set(p.rows.map((r) => r.level))];
  const have = new Set((await db.gameQuestion.findMany({ where: { level: { in: levels } }, select: { level: true, text: true } })).map((q) => questionKey(q.level, q.text)));
  const duplicates = [...p.duplicates];
  const fresh = p.rows.filter((r) => { if (have.has(questionKey(r.level, r.text))) { duplicates.push({ line: r.line, text: r.text.slice(0, 60) }); return false; } return true; });
  const cats = new Map((await db.gameCategory.findMany({ select: { id: true, name: true } })).map((c) => [c.name.toLowerCase(), c.id]));
  const newCategories: string[] = [];
  for (const r of fresh) if (!cats.has(r.category.toLowerCase()) && !newCategories.some((n) => n.toLowerCase() === r.category.toLowerCase())) newCategories.push(r.category);
  duplicates.sort((a, b) => a.line - b.line);
  const report = { ok: true as const, total: p.total, valid: fresh.length, duplicates, errors: p.errors, newCategories };
  if (!commit || fresh.length === 0) return { ...report, committed: false, created: 0 };
  await db.$transaction(async (tx) => {
    let order = ((await tx.gameCategory.aggregate({ _max: { order: true } }))._max.order ?? 0);
    for (const name of newCategories) cats.set(name.toLowerCase(), (await tx.gameCategory.create({ data: { name, order: ++order } })).id);
    await tx.gameQuestion.createMany({
      data: fresh.map((r) => ({ categoryId: cats.get(r.category.toLowerCase())!, level: r.level, difficulty: r.difficulty, points: r.points, text: r.text, answer: r.answer, options: r.options.length ? JSON.stringify(r.options) : "", createdById: u.id })),
    });
  });
  await audit({ actorId: u.id, action: "game.question.import", entityType: "GameQuestion", entityId: "csv", metadata: { created: fresh.length, duplicates: duplicates.length, errors: p.errors.length, newCategories: newCategories.length } });
  return { ...report, committed: true, created: fresh.length };
}

// ───────── competitions ─────────

async function ownCompetition(u: U, id: string) {
  const c = await db.gameCompetition.findUnique({ where: { id }, select: { id: true, createdById: true, status: true, level: true } });
  if (!c) return fail("notFound");
  if (!manage(u, c.createdById)) return fail("forbidden");
  return c;
}
const isErr = (x: unknown): x is Err => !!x && typeof x === "object" && (x as Err).ok === false;

export async function listCompetitions(u: U) {
  if (!manage(u)) return [];
  return db.gameCompetition.findMany({
    where: u.role === "ADMIN" ? {} : { createdById: u.id }, orderBy: { date: "desc" }, take: 100,
    select: { id: true, title: true, date: true, level: true, status: true, _count: { select: { teams: true, matches: true } } },
  });
}

export async function createCompetition(u: U, i: { title: string; date: string; description: string; level: string }) {
  if (!manage(u)) return fail("forbidden");
  const c = await db.gameCompetition.create({ data: { title: i.title.trim(), date: day(i.date), description: i.description.trim(), level: i.level, createdById: u.id } });
  await audit({ actorId: u.id, action: "game.competition.create", entityType: "GameCompetition", entityId: c.id, metadata: { title: c.title, level: c.level } });
  return { ok: true as const, id: c.id };
}

export async function updateCompetition(u: U, id: string, i: { title: string; date: string; description: string; level: string }) {
  const c = await ownCompetition(u, id);
  if (isErr(c)) return c;
  if (c.status === "FINISHED") return fail("locked");
  await db.gameCompetition.update({ where: { id }, data: { title: i.title.trim(), date: day(i.date), description: i.description.trim(), level: i.level } });
  await audit({ actorId: u.id, action: "game.competition.update", entityType: "GameCompetition", entityId: id });
  return { ok: true as const };
}

export async function deleteCompetition(u: U, id: string) {
  const c = await ownCompetition(u, id);
  if (isErr(c)) return c;
  await db.gameCompetition.delete({ where: { id } });
  await audit({ actorId: u.id, action: "game.competition.delete", entityType: "GameCompetition", entityId: id });
  return { ok: true as const };
}

export async function getCompetition(u: U, id: string) {
  const c = await ownCompetition(u, id);
  if (isErr(c)) return null;
  return db.gameCompetition.findUnique({
    where: { id },
    select: {
      id: true, title: true, date: true, description: true, level: true, status: true,
      teams: { orderBy: { order: "asc" }, select: { id: true, name: true, color: true, startScore: true, sourceGroupId: true, finalScore: true, finalRank: true, isWinner: true, members: { select: { student: { select: { id: true, fullName: true } } } } } },
      matches: { orderBy: { order: "asc" }, select: { id: true, type: true, status: true, config: true } },
      awards: { select: { id: true, prizeName: true, teamId: true, studentId: true, student: { select: { fullName: true } } } },
      _count: { select: { matches: true } },
    },
  });
}

// ───────── teams ─────────

/** Students a user may put into teams: admin any active student, teacher only students of their own groups. */
export async function pickableStudents(u: U) {
  if (!manage(u)) return [];
  const where = u.role === "ADMIN" ? { status: "ACTIVE" } : { status: "ACTIVE", group: { teacherId: u.id } };
  const rows = await db.enrollment.findMany({ where: { ...where, student: { status: "ACTIVE", role: "STUDENT" } }, select: { groupId: true, group: { select: { name: true } }, student: { select: { id: true, fullName: true } } }, orderBy: { student: { fullName: "asc" } } });
  return rows.map((r) => ({ id: r.student.id, name: r.student.fullName, groupId: r.groupId, group: r.group.name }));
}

export async function pickableGroups(u: U) {
  if (!manage(u)) return [];
  return db.group.findMany({ where: { status: { not: "ARCHIVED" }, ...(u.role === "ADMIN" ? {} : { teacherId: u.id }) }, orderBy: { name: "asc" }, select: { id: true, name: true, level: true, enrollments: { where: { status: "ACTIVE", student: { status: "ACTIVE" } }, select: { studentId: true } } } })
    .then((gs) => gs.map((g) => ({ id: g.id, name: g.name, level: g.level, studentIds: g.enrollments.map((e) => e.studentId) })));
}

/** Replaces the teams of a competition. Only before any game has been played; one student in one team; a teacher uses only their own students. */
export async function saveTeams(u: U, competitionId: string, teams: { name: string; color: string; startScore: number; sourceGroupId?: string | null; studentIds: string[] }[]) {
  const c = await ownCompetition(u, competitionId);
  if (isErr(c)) return c;
  if (c.status === "FINISHED") return fail("locked");
  if (await db.gameMatch.count({ where: { competitionId, status: "FINISHED" } })) return fail("locked");
  const bad = checkTeams(teams);
  if (bad) return fail(bad);
  const ids = [...new Set(teams.flatMap((t) => t.studentIds))];
  const allowed = new Set((await pickableStudents(u)).map((s) => s.id));
  if (ids.some((id) => !allowed.has(id))) return fail("notTeacherStudent");
  await db.$transaction(async (tx) => {
    await tx.gameMatch.deleteMany({ where: { competitionId } }); // a changed team list invalidates unplayed boards
    await tx.gameTeam.deleteMany({ where: { competitionId } });
    for (const [i, t] of teams.entries()) {
      const team = await tx.gameTeam.create({ data: { competitionId, name: t.name.trim(), color: t.color, startScore: t.startScore, order: i, sourceGroupId: t.sourceGroupId ?? null } });
      if (t.studentIds.length) await tx.gameTeamMember.createMany({ data: t.studentIds.map((studentId) => ({ competitionId, teamId: team.id, studentId })) });
    }
    await tx.gameCompetition.update({ where: { id: competitionId }, data: { status: "ACTIVE" } });
  });
  await audit({ actorId: u.id, action: "game.teams.save", entityType: "GameCompetition", entityId: competitionId, metadata: { teams: teams.length, students: ids.length } });
  return { ok: true as const };
}

/** The random split used by the team form (the shuffle itself is the pure `splitRandom`). */
export const randomSplit = splitRandom;

// ───────── games ─────────

export async function createMatch(u: U, competitionId: string, cfg: MatchConfig) {
  const c = await ownCompetition(u, competitionId);
  if (isErr(c)) return c;
  if (c.status === "FINISHED") return fail("locked");
  const teams = await db.gameTeam.findMany({ where: { competitionId }, orderBy: { order: "asc" }, select: { id: true, name: true, members: { select: { student: { select: { fullName: true } } } } } });
  if (teams.length < 2) return fail("needTeams");
  const teamIds = new Set(teams.map((t) => t.id));
  const bank = await db.gameQuestion.findMany({ where: { level: c.level }, select: { id: true, categoryId: true, level: true, points: true, difficulty: true } });
  let state: unknown;
  if (cfg.type === "JEOPARDY") {
    const b = buildBoard(bank, { level: c.level, categoryIds: cfg.categoryIds, rows: cfg.rows, bonus: cfg.bonus });
    if (!b.ok) return fail(b.code, b.missing ? JSON.stringify(b.missing) : undefined);
    state = { board: b.board, scores: Object.fromEntries(teams.map((t) => [t.id, 0])) } satisfies JeopardyState;
  } else if (cfg.type === "TUG") {
    if (cfg.teamIds.some((id) => !teamIds.has(id)) || cfg.teamIds[0] === cfg.teamIds[1]) return fail("invalid");
    const queue = pickQueue(bank, { level: c.level, categoryIds: cfg.categoryIds, count: cfg.questions }).map((q) => q.id);
    if (queue.length === 0) return fail("notEnoughQuestions");
    state = { tug: newTug(cfg.steps, Math.min(cfg.questions, queue.length)), queue, index: 0 };
  } else if (cfg.type === "RACE") {
    if (cfg.teamIds.some((id) => !teamIds.has(id)) || new Set(cfg.teamIds).size !== cfg.teamIds.length) return fail("invalid");
    const queue = pickQueue(bank, { level: c.level, categoryIds: cfg.categoryIds, count: cfg.questions }).map((q) => q.id);
    if (queue.length === 0) return fail("notEnoughQuestions");
    state = { race: newRace(cfg.teamIds, cfg.finish), queue, index: 0 };
  } else {
    let items: string[] = [];
    if (cfg.source === "TEAMS") items = teams.map((t) => t.name);
    else if (cfg.source === "STUDENTS") items = teams.flatMap((t) => t.members.map((m) => m.student.fullName));
    else if (cfg.source === "CATEGORIES") items = (await db.gameCategory.findMany({ orderBy: { order: "asc" }, select: { name: true } })).map((x) => x.name);
    else if (cfg.source === "PRIZES") items = (await db.gamePrize.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { name: true } })).map((x) => x.name);
    else items = cfg.custom;
    if (items.length < 2) return fail("invalid");
    state = { items, history: [] as string[] };
  }
  const order = await db.gameMatch.count({ where: { competitionId } });
  const m = await db.gameMatch.create({ data: { competitionId, type: cfg.type, config: JSON.stringify(cfg), state: JSON.stringify(state), order } });
  await db.gameCompetition.update({ where: { id: competitionId }, data: { status: "ACTIVE" } });
  await audit({ actorId: u.id, action: "game.match.create", entityType: "GameMatch", entityId: m.id, metadata: { type: cfg.type } });
  return { ok: true as const, id: m.id };
}

/** Everything the projector screen needs. Staff only (it contains answers). */
export async function getMatchForPlay(u: U, matchId: string) {
  const m = await db.gameMatch.findUnique({ where: { id: matchId }, select: { id: true, type: true, status: true, config: true, state: true, competition: { select: { id: true, title: true, level: true, createdById: true } } } });
  if (!m || !manage(u, m.competition.createdById)) return null;
  const teams = await db.gameTeam.findMany({ where: { competitionId: m.competition.id }, orderBy: { order: "asc" }, select: { id: true, name: true, color: true, startScore: true, members: { select: { student: { select: { fullName: true } } } } } });
  const state = parse<Record<string, unknown>>(m.state, {});
  const ids = new Set<string>();
  const board = state.board as JeopardyState["board"] | undefined;
  board?.forEach((c) => c.cells.forEach((x) => x.questionId && ids.add(x.questionId)));
  (state.queue as string[] | undefined)?.forEach((id) => ids.add(id));
  const qs = ids.size ? await db.gameQuestion.findMany({ where: { id: { in: [...ids] } }, select: { id: true, text: true, answer: true, points: true, difficulty: true, category: { select: { name: true } }, categoryId: true } }) : [];
  const cats = board ? await db.gameCategory.findMany({ where: { id: { in: board.map((c) => c.categoryId) } }, select: { id: true, name: true } }) : [];
  return {
    id: m.id, type: m.type, status: m.status, config: parse<MatchConfig>(m.config, {} as MatchConfig), state,
    competition: { id: m.competition.id, title: m.competition.title, level: m.competition.level },
    teams: teams.map((t) => ({ id: t.id, name: t.name, color: t.color, startScore: t.startScore, members: t.members.map((x) => x.student.fullName) })),
    questions: Object.fromEntries(qs.map((q) => [q.id, { text: q.text, answer: q.answer, points: q.points, difficulty: q.difficulty, category: q.category.name }])),
    categories: Object.fromEntries(cats.map((c) => [c.id, c.name])),
  };
}

export async function saveMatchState(u: U, matchId: string, state: unknown) {
  const m = await db.gameMatch.findUnique({ where: { id: matchId }, select: { status: true, competition: { select: { createdById: true } } } });
  if (!m) return fail("notFound");
  if (!manage(u, m.competition.createdById)) return fail("forbidden");
  if (m.status === "FINISHED") return fail("locked");
  const json = JSON.stringify(state);
  if (json.length > 200_000) return fail("invalid");
  await db.gameMatch.update({ where: { id: matchId }, data: { state: json } });
  return { ok: true as const };
}

/** Closes a game: the results are computed HERE from the saved state, never taken from the client's totals. */
export async function finishMatch(u: U, matchId: string, state: unknown) {
  const m = await db.gameMatch.findUnique({ where: { id: matchId }, select: { id: true, type: true, status: true, competitionId: true, config: true, competition: { select: { createdById: true } } } });
  if (!m) return fail("notFound");
  if (!manage(u, m.competition.createdById)) return fail("forbidden");
  if (m.status === "FINISHED") return fail("locked");
  const st = state as Record<string, unknown>;
  let rows: { teamId: string; score: number; rank: number; isWinner: boolean }[] = [];
  if (m.type === "JEOPARDY") {
    const scores = (st.scores ?? {}) as Record<string, number>;
    rows = rankTeams(Object.entries(scores).map(([id, score]) => ({ id, score: Number(score) || 0 }))).map((r) => ({ teamId: r.id, score: r.score, rank: r.rank, isWinner: r.isWinner }));
  } else if (m.type === "TUG") {
    const cfg = parse<{ teamIds: string[] }>(m.config, { teamIds: [] });
    const w = (st.tug as TugState | undefined)?.winner ?? null;
    const [a, b] = cfg.teamIds as [string, string];
    rows = [{ teamId: a, score: w === "A" ? 100 : w === null ? 50 : 0, rank: w === "A" || w === null ? 1 : 2, isWinner: w === "A" }, { teamId: b, score: w === "B" ? 100 : w === null ? 50 : 0, rank: w === "B" || w === null ? 1 : 2, isWinner: w === "B" }];
  } else if (m.type === "RACE") {
    rows = raceStandings(st.race as RaceState).map((r) => ({ teamId: r.id, score: placePoints(r.rank), rank: r.rank, isWinner: r.rank === 1 }));
  }
  await db.$transaction(async (tx) => {
    await tx.gameMatchResult.deleteMany({ where: { matchId } });
    if (rows.length) await tx.gameMatchResult.createMany({ data: rows.map((r) => ({ matchId, ...r })) });
    await tx.gameMatch.update({ where: { id: matchId }, data: { status: "FINISHED", finishedAt: new Date(), state: JSON.stringify(state) } });
  });
  await audit({ actorId: u.id, action: "game.match.finish", entityType: "GameMatch", entityId: matchId, metadata: { type: m.type, results: rows.length } });
  return { ok: true as const };
}

/** Closes the competition: totals (start score + games), places and winners are stored on the teams. */
export async function finishCompetition(u: U, id: string) {
  const c = await ownCompetition(u, id);
  if (isErr(c)) return c;
  if (c.status === "FINISHED") return fail("locked");
  const [teams, results] = await Promise.all([
    db.gameTeam.findMany({ where: { competitionId: id }, select: { id: true, startScore: true } }),
    db.gameMatchResult.findMany({ where: { match: { competitionId: id, status: "FINISHED" } }, select: { teamId: true, score: true } }),
  ]);
  if (teams.length < 2) return fail("needTeams");
  const ranked = rankTeams(competitionTotals(teams, results));
  await db.$transaction([
    ...ranked.map((r) => db.gameTeam.update({ where: { id: r.id }, data: { finalScore: r.score, finalRank: r.rank, isWinner: r.isWinner } })),
    db.gameCompetition.update({ where: { id }, data: { status: "FINISHED", finishedAt: new Date() } }),
  ]);
  await audit({ actorId: u.id, action: "game.competition.finish", entityType: "GameCompetition", entityId: id, metadata: { winners: ranked.filter((r) => r.isWinner).length } });
  return { ok: true as const };
}

// ───────── prizes ─────────

export async function listPrizes(u: U) {
  if (!manage(u)) return [];
  return db.gamePrize.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } });
}

export async function addPrize(u: U, name: string) {
  if (!manage(u)) return fail("forbidden");
  const n = name.trim();
  if (!n || n.length > 60) return fail("invalid");
  if (await db.gamePrize.findUnique({ where: { name: n } })) return fail("exists");
  const p = await db.gamePrize.create({ data: { name: n } });
  await audit({ actorId: u.id, action: "game.prize.add", entityType: "GamePrize", entityId: p.id });
  return { ok: true as const };
}

export async function removePrize(u: U, id: string) {
  if (!manage(u)) return fail("forbidden");
  await db.gamePrize.deleteMany({ where: { id } });
  await audit({ actorId: u.id, action: "game.prize.remove", entityType: "GamePrize", entityId: id });
  return { ok: true as const };
}

/** A prize to a team OR to one student of the competition. */
export async function awardPrize(u: U, competitionId: string, prizeName: string, to: { teamId?: string; studentId?: string }) {
  const c = await ownCompetition(u, competitionId);
  if (isErr(c)) return c;
  if (!!to.teamId === !!to.studentId || !prizeName.trim()) return fail("invalid");
  if (to.teamId && !(await db.gameTeam.findFirst({ where: { id: to.teamId, competitionId }, select: { id: true } }))) return fail("notFound");
  if (to.studentId && !(await db.gameTeamMember.findFirst({ where: { studentId: to.studentId, competitionId }, select: { id: true } }))) return fail("notFound");
  const a = await db.gamePrizeAward.create({ data: { competitionId, prizeName: prizeName.trim(), teamId: to.teamId ?? null, studentId: to.studentId ?? null } });
  await audit({ actorId: u.id, action: "game.prize.award", entityType: "GamePrizeAward", entityId: a.id, metadata: { prize: prizeName, to: to.teamId ? "team" : "student" } });
  return { ok: true as const };
}

// ───────── results and ranking (staff and students) ─────────

export async function finishedCompetitions(u: U, onlyMine = false) {
  if (!can(u, "game:view") && !manage(u)) return [];
  const rows = await db.gameCompetition.findMany({
    where: { status: "FINISHED", ...(onlyMine && { members: { some: { studentId: u.id } } }) }, orderBy: { date: "desc" }, take: 100,
    select: { id: true, title: true, date: true, level: true, teams: { orderBy: { finalRank: "asc" }, select: { id: true, name: true, color: true, finalScore: true, finalRank: true, isWinner: true } } },
  });
  return rows;
}

export async function competitionResult(u: U, id: string) {
  if (!can(u, "game:view") && !manage(u)) return null;
  const c = await db.gameCompetition.findFirst({
    where: { id, status: "FINISHED" },
    select: {
      id: true, title: true, date: true, level: true, description: true,
      teams: { orderBy: { finalRank: "asc" }, select: { id: true, name: true, color: true, finalScore: true, finalRank: true, isWinner: true, members: { select: { student: { select: { id: true, fullName: true } } } } } },
      matches: { where: { status: "FINISHED" }, orderBy: { order: "asc" }, select: { id: true, type: true, results: { orderBy: { rank: "asc" }, select: { teamId: true, score: true, rank: true, isWinner: true } } } },
      awards: { select: { id: true, prizeName: true, teamId: true, student: { select: { fullName: true } } } },
    },
  });
  return c;
}

/** Overall ranking: how many competitions each student took part in and won, and prizes. */
export async function studentRanking(u: U) {
  if (!can(u, "game:view") && !manage(u)) return [];
  const members = await db.gameTeamMember.findMany({
    where: { competition: { status: "FINISHED" } },
    select: { studentId: true, student: { select: { fullName: true } }, team: { select: { isWinner: true } } },
  });
  const prizes = await db.gamePrizeAward.groupBy({ by: ["studentId"], where: { studentId: { not: null }, competition: { status: "FINISHED" } }, _count: true });
  const prizeBy = new Map(prizes.map((p) => [p.studentId, p._count]));
  const by = new Map<string, { id: string; name: string; played: number; won: number; prizes: number }>();
  for (const m of members) {
    const r = by.get(m.studentId) ?? { id: m.studentId, name: m.student.fullName, played: 0, won: 0, prizes: prizeBy.get(m.studentId) ?? 0 };
    r.played++; if (m.team.isWinner) r.won++;
    by.set(m.studentId, r);
  }
  return [...by.values()].sort((a, b) => b.won - a.won || b.played - a.played || a.name.localeCompare(b.name));
}

export { LEVELS };
