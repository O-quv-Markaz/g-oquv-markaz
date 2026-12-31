import type { PlayData } from "@/components/games/play/kit";
import { matchResults, planImport, buildMatchState, type MatchResultRow } from "../game-build";
import { checkTeams, competitionTotals, rankTeams, isLevel, type PickQuestion } from "../game-core";
import { questionKey } from "../game-import";
import { matchConfigSchema, type MatchConfig } from "../game-schema";
import type { CompetitionOp } from "../game-sync-schema";
import { enqueue } from "./queue";
import { uuid, type Store } from "./store";

/**
 * The offline games app's data: everything lives in the Store (IndexedDB), nothing needs the network. The rules are the SAME pure functions the
 * server uses (game-build / game-core), so a game played offline gives exactly the result the server will work out when it receives it.
 */
export interface SnapshotQuestion { id: string; categoryId: string; level: string; difficulty: number; points: number; text: string; answer: string; options: string[] }
export interface Snapshot {
  at: string; user?: { id: string; name: string; role: string };
  categories: { id: string; name: string }[]; questions: SnapshotQuestion[];
  groups: { id: string; name: string; level: string | null; studentIds: string[] }[];
  students: { id: string; name: string; groupId: string; group: string }[]; prizes: string[];
}
export interface LocalQuestion { id: string; category: string; level: string; difficulty: number; points: number; text: string; answer: string; options: string[] }
export interface LocalTeam { id: string; name: string; color: string; startScore: number; sourceGroupId: string | null; studentIds: string[]; finalScore?: number; finalRank?: number; isWinner?: boolean }
export interface LocalCompetition {
  id: string; title: string; date: string; description: string; level: string; status: "ACTIVE" | "FINISHED";
  teams: LocalTeam[]; awards: { id: string; prizeName: string; teamId?: string; studentId?: string }[]; createdAt: number; synced: boolean;
}
export interface LocalMatch { id: string; competitionId: string; type: string; status: "PENDING" | "FINISHED"; config: MatchConfig; state: Record<string, unknown>; order: number }
export type Fail = { ok: false; code: string; message?: string };
const fail = (code: string, message?: string): Fail => ({ ok: false, code, message });

export const getSnapshot = (s: Store) => s.get<Snapshot>("kv", "snapshot");
export const saveSnapshot = (s: Store, snap: Snapshot) => s.put("kv", "snapshot", snap);

// ───────── the question bank (downloaded questions + the ones added offline) ─────────
export interface BankQuestion extends PickQuestion { text: string; answer: string; options: string[]; category: string }
export async function getBank(s: Store): Promise<{ categories: { id: string; name: string }[]; questions: BankQuestion[] }> {
  const snap = await getSnapshot(s);
  const cats = [...(snap?.categories ?? [])];
  const byName = new Map(cats.map((c) => [c.name.toLowerCase(), c.id]));
  const locals = await s.all<LocalQuestion>("questions");
  for (const q of locals) if (!byName.has(q.category.toLowerCase())) { const id = `local:${q.category.toLowerCase()}`; byName.set(q.category.toLowerCase(), id); cats.push({ id, name: q.category }); }
  const name = new Map(cats.map((c) => [c.id, c.name]));
  const seen = new Set<string>();
  const questions: BankQuestion[] = [];
  for (const q of locals) { const k = questionKey(q.level, q.text); if (seen.has(k)) continue; seen.add(k); questions.push({ id: q.id, categoryId: byName.get(q.category.toLowerCase())!, level: q.level, difficulty: q.difficulty, points: q.points, text: q.text, answer: q.answer, options: q.options, category: q.category }); }
  for (const q of snap?.questions ?? []) { const k = questionKey(q.level, q.text); if (seen.has(k)) continue; seen.add(k); questions.push({ ...q, category: name.get(q.categoryId) ?? "" }); }
  return { categories: cats, questions };
}

export interface LocalImportReport {
  ok: true; committed: boolean; total: number; valid: number; created: number;
  duplicates: { line: number; text: string }[]; errors: { line: number; code: string; text: string }[]; newCategories: string[];
}
/** CSV import without the network: the file was read on this computer; the good rows are saved here and queued for the server. */
export async function importLocal(s: Store, csv: string, commit: boolean): Promise<LocalImportReport | { ok: false; code: string; missing?: string[] }> {
  const bank = await getBank(s);
  const plan = planImport(csv, new Set(bank.questions.map((q) => questionKey(q.level, q.text))), bank.categories.map((c) => c.name));
  if (!plan.ok) return plan;
  const report = { ok: true as const, total: plan.total, valid: plan.fresh.length, duplicates: plan.duplicates, errors: plan.errors, newCategories: plan.newCategories };
  if (!commit || plan.fresh.length === 0) return { ...report, committed: false, created: 0 };
  const items = plan.fresh.map((r) => ({ clientId: uuid(), category: r.category, level: r.level, text: r.text, answer: r.answer, options: r.options, difficulty: r.difficulty, points: r.points }));
  for (const i of items) await s.put("questions", i.clientId, { id: i.clientId, category: i.category, level: i.level, difficulty: i.difficulty, points: i.points, text: i.text, answer: i.answer, options: i.options } satisfies LocalQuestion);
  const opId = uuid();
  await enqueue(s, `questions:${opId}`, { type: "questions", clientId: opId, items });
  return { ...report, committed: true, created: items.length };
}

// ───────── competitions ─────────
export const listCompetitions = async (s: Store) => (await s.all<LocalCompetition>("competitions")).sort((a, b) => b.createdAt - a.createdAt);
export const getCompetition = (s: Store, id: string) => s.get<LocalCompetition>("competitions", id);
export const listMatches = async (s: Store, competitionId: string) => (await s.all<LocalMatch>("matches")).filter((m) => m.competitionId === competitionId).sort((a, b) => a.order - b.order);

export async function createCompetition(s: Store, i: { title: string; date: string; description: string; level: string }): Promise<LocalCompetition | Fail> {
  if (!i.title.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(i.date) || !isLevel(i.level)) return fail("invalid");
  const c: LocalCompetition = { id: uuid(), title: i.title.trim().slice(0, 120), date: i.date, description: i.description.trim().slice(0, 1000), level: i.level, status: "ACTIVE", teams: [], awards: [], createdAt: Date.now(), synced: false };
  await s.put("competitions", c.id, c);
  return c;
}

/** The queue holds ONE entry per competition: its newest version, whole. */
export function toOp(c: LocalCompetition, matches: LocalMatch[]): CompetitionOp {
  return {
    type: "competition", clientId: c.id, title: c.title, date: c.date, description: c.description, level: c.level as CompetitionOp["level"], status: c.status,
    teams: c.teams.map((t) => ({ clientId: t.id, name: t.name, color: t.color, startScore: t.startScore, sourceGroupId: t.sourceGroupId, studentIds: t.studentIds })),
    matches: matches.map((m) => ({ clientId: m.id, type: m.type as "JEOPARDY", status: m.status, config: m.config, state: m.state, order: m.order })),
    awards: c.awards.map((a) => ({ clientId: a.id, prizeName: a.prizeName, teamClientId: a.teamId, studentId: a.studentId })),
  };
}
async function queueCompetition(s: Store, c: LocalCompetition) {
  if (c.teams.length < 2) return;
  c.synced = false;
  await s.put("competitions", c.id, c);
  await enqueue(s, `competition:${c.id}`, toOp(c, await listMatches(s, c.id)));
}

export async function saveTeams(s: Store, id: string, teams: Omit<LocalTeam, "id">[]): Promise<{ ok: true } | Fail> {
  const c = await getCompetition(s, id);
  if (!c) return fail("notFound");
  if (c.status === "FINISHED") return fail("locked");
  const ms = await listMatches(s, id);
  if (ms.some((m) => m.status === "FINISHED")) return fail("locked");
  const bad = checkTeams(teams);
  if (bad) return fail(bad);
  const snap = await getSnapshot(s);
  const allowed = new Set((snap?.students ?? []).map((x) => x.id));
  if (teams.some((t) => t.studentIds.some((x) => !allowed.has(x)))) return fail("notTeacherStudent");
  for (const m of ms) await s.del("matches", m.id); // a changed team list invalidates unplayed boards (same as online)
  c.teams = teams.map((t) => ({ ...t, id: uuid() }));
  c.awards = [];
  await queueCompetition(s, c);
  return { ok: true };
}

export async function createMatch(s: Store, id: string, cfgInput: unknown): Promise<{ ok: true; id: string } | Fail> {
  const c = await getCompetition(s, id);
  if (!c) return fail("notFound");
  if (c.status === "FINISHED") return fail("locked");
  const cfg = matchConfigSchema.safeParse(cfgInput);
  if (!cfg.success) return fail("invalid");
  const bank = await getBank(s);
  const snap = await getSnapshot(s);
  const built = buildMatchState(cfg.data, {
    level: c.level, bank: bank.questions.filter((q) => q.level === c.level),
    teams: c.teams.map((t) => ({ id: t.id, name: t.name, members: t.studentIds.map((x) => snap?.students.find((st) => st.id === x)?.name ?? "") })),
    categoryNames: bank.categories.map((x) => x.name), prizeNames: snap?.prizes ?? [],
  });
  if (!built.ok) return fail(built.code, built.message);
  const m: LocalMatch = { id: uuid(), competitionId: id, type: cfg.data.type, status: "PENDING", config: cfg.data, state: built.state, order: (await listMatches(s, id)).length };
  await s.put("matches", m.id, m);
  return { ok: true, id: m.id };
}

/** Everything the projector screen needs (the same shape the server gives). */
export async function getPlayData(s: Store, matchId: string): Promise<(PlayData & { competitionId: string }) | null> {
  const m = await s.get<LocalMatch>("matches", matchId);
  const c = m && (await getCompetition(s, m.competitionId));
  if (!m || !c) return null;
  const bank = await getBank(s);
  const snap = await getSnapshot(s);
  const ids = new Set<string>();
  const board = m.state.board as { categoryId: string; cells: { questionId: string }[] }[] | undefined;
  board?.forEach((col) => col.cells.forEach((x) => x.questionId && ids.add(x.questionId)));
  (m.state.queue as string[] | undefined)?.forEach((x) => ids.add(x));
  const questions: PlayData["questions"] = {};
  for (const q of bank.questions) if (ids.has(q.id)) questions[q.id] = { text: q.text, answer: q.answer, points: q.points, difficulty: q.difficulty, category: q.category };
  const categories: Record<string, string> = {};
  board?.forEach((col) => { categories[col.categoryId] = bank.categories.find((x) => x.id === col.categoryId)?.name ?? ""; });
  return {
    id: m.id, type: m.type, status: m.status, config: m.config, state: m.state, competition: { id: c.id, title: c.title, level: c.level }, competitionId: c.id,
    teams: c.teams.map((t) => ({ id: t.id, name: t.name, color: t.color, startScore: t.startScore, members: t.studentIds.map((x) => snap?.students.find((st) => st.id === x)?.name ?? "") })), questions, categories,
  };
}

export async function saveMatchState(s: Store, matchId: string, state: Record<string, unknown>): Promise<void> {
  const m = await s.get<LocalMatch>("matches", matchId);
  if (m && m.status !== "FINISHED") await s.put("matches", matchId, { ...m, state });
}

export async function finishMatch(s: Store, matchId: string, state: Record<string, unknown>): Promise<{ ok: true } | Fail> {
  const m = await s.get<LocalMatch>("matches", matchId);
  const c = m && (await getCompetition(s, m.competitionId));
  if (!m || !c) return fail("notFound");
  if (m.status === "FINISHED") return fail("locked");
  await s.put("matches", matchId, { ...m, status: "FINISHED", state });
  await queueCompetition(s, c);
  return { ok: true };
}

export function matchRows(m: LocalMatch): MatchResultRow[] {
  return m.status === "FINISHED" ? matchResults(m.type, m.config as { teamIds?: string[] }, m.state) : [];
}

export async function awardPrize(s: Store, id: string, prizeName: string, to: { teamId?: string; studentId?: string }): Promise<{ ok: true } | Fail> {
  const c = await getCompetition(s, id);
  if (!c) return fail("notFound");
  if (!prizeName.trim() || !!to.teamId === !!to.studentId) return fail("invalid");
  if (to.teamId && !c.teams.some((t) => t.id === to.teamId)) return fail("notFound");
  if (to.studentId && !c.teams.some((t) => t.studentIds.includes(to.studentId!))) return fail("notFound");
  c.awards.push({ id: uuid(), prizeName: prizeName.trim().slice(0, 80), ...(to.teamId ? { teamId: to.teamId } : { studentId: to.studentId }) });
  await queueCompetition(s, c);
  return { ok: true };
}

/** Totals = starting score + every finished game; places and winners are stored on the teams (like the server does). */
export function standings(c: LocalCompetition, matches: LocalMatch[]) {
  const rows = matches.flatMap((m) => matchRows(m));
  return rankTeams(competitionTotals(c.teams.map((t) => ({ id: t.id, startScore: t.startScore })), rows));
}

export async function finishCompetition(s: Store, id: string): Promise<{ ok: true } | Fail> {
  const c = await getCompetition(s, id);
  if (!c) return fail("notFound");
  if (c.status === "FINISHED") return fail("locked");
  if (c.teams.length < 2) return fail("needTeams");
  const ranked = standings(c, await listMatches(s, id));
  c.teams = c.teams.map((t) => { const r = ranked.find((x) => x.id === t.id)!; return { ...t, finalScore: r.score, finalRank: r.rank, isWinner: r.isWinner }; });
  c.status = "FINISHED";
  await queueCompetition(s, c);
  return { ok: true };
}

export async function deleteCompetition(s: Store, id: string): Promise<void> {
  const c = await getCompetition(s, id);
  if (!c || c.synced) { if (c) await s.del("competitions", id); return; }
  for (const m of await listMatches(s, id)) await s.del("matches", m.id);
  await s.del("competitions", id);
  await s.del("outbox", `competition:${id}`);
}

/** After the server accepted a competition: it is no longer "waiting". */
export async function markSynced(s: Store, doneKeys: string[]): Promise<void> {
  for (const k of doneKeys) {
    if (!k.startsWith("competition:")) continue;
    const c = await getCompetition(s, k.slice("competition:".length));
    if (c) await s.put("competitions", c.id, { ...c, synced: true });
  }
}
