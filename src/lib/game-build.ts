import {
  buildBoard, newRace, newTug, pickQueue, placePoints, raceStandings, rankTeams, defaultRng,
  type JeopardyState, type PickQuestion, type RaceState, type Rng, type TugState,
} from "./game-core";
import { questionKey, parseQuestions, type ImportIssue, type ImportRow, type ParsedImport } from "./game-import";
import type { MatchConfig } from "./game-schema";

/**
 * Pure builders shared by the server and the offline app (no database, no browser): the state of a new game, the results of a finished game and
 * the CSV import plan. The same code runs online and offline, so the two can never disagree.
 */
export type BuildCode = "notEnoughCategories" | "notEnoughQuestions" | "invalid" | "needTeams";
export type BuildResult = { ok: true; state: Record<string, unknown> } | { ok: false; code: BuildCode; message?: string };
export interface BuildTeam { id: string; name: string; members: string[] }
export interface BuildContext { level: string; teams: BuildTeam[]; bank: PickQuestion[]; categoryNames: string[]; prizeNames: string[] }

export function buildMatchState(cfg: MatchConfig, ctx: BuildContext, rng: Rng = defaultRng): BuildResult {
  const { teams } = ctx;
  if (teams.length < 2) return { ok: false, code: "needTeams" };
  const ids = new Set(teams.map((t) => t.id));
  if (cfg.type === "JEOPARDY") {
    const b = buildBoard(ctx.bank, { level: ctx.level, categoryIds: cfg.categoryIds, rows: cfg.rows, bonus: cfg.bonus }, rng);
    if (!b.ok) return { ok: false, code: b.code, message: b.missing ? JSON.stringify(b.missing) : undefined };
    return { ok: true, state: { board: b.board, scores: Object.fromEntries(teams.map((t) => [t.id, 0])) } satisfies JeopardyState };
  }
  if (cfg.type === "TUG") {
    if (cfg.teamIds.some((id) => !ids.has(id)) || cfg.teamIds[0] === cfg.teamIds[1]) return { ok: false, code: "invalid" };
    const queue = pickQueue(ctx.bank, { level: ctx.level, categoryIds: cfg.categoryIds, count: cfg.questions }, rng).map((q) => q.id);
    if (queue.length === 0) return { ok: false, code: "notEnoughQuestions" };
    return { ok: true, state: { tug: newTug(cfg.steps, Math.min(cfg.questions, queue.length)), queue, index: 0 } };
  }
  if (cfg.type === "RACE") {
    if (cfg.teamIds.some((id) => !ids.has(id)) || new Set(cfg.teamIds).size !== cfg.teamIds.length) return { ok: false, code: "invalid" };
    const queue = pickQueue(ctx.bank, { level: ctx.level, categoryIds: cfg.categoryIds, count: cfg.questions }, rng).map((q) => q.id);
    if (queue.length === 0) return { ok: false, code: "notEnoughQuestions" };
    return { ok: true, state: { race: newRace(cfg.teamIds, cfg.finish), queue, index: 0 } };
  }
  const items = cfg.source === "TEAMS" ? teams.map((t) => t.name)
    : cfg.source === "STUDENTS" ? teams.flatMap((t) => t.members)
    : cfg.source === "CATEGORIES" ? ctx.categoryNames
    : cfg.source === "PRIZES" ? ctx.prizeNames : cfg.custom;
  if (items.length < 2) return { ok: false, code: "invalid" };
  return { ok: true, state: { items, history: [] as string[] } };
}

export interface MatchResultRow { teamId: string; score: number; rank: number; isWinner: boolean }

/** The results of a finished game, worked out from its saved state (never from totals sent by a client). The wheel has none. */
export function matchResults(type: string, config: { teamIds?: string[] }, state: unknown): MatchResultRow[] {
  const st = (state ?? {}) as Record<string, unknown>;
  if (type === "JEOPARDY") {
    const scores = (st.scores ?? {}) as Record<string, number>;
    return rankTeams(Object.entries(scores).map(([id, score]) => ({ id, score: Number(score) || 0 }))).map((r) => ({ teamId: r.id, score: r.score, rank: r.rank, isWinner: r.isWinner }));
  }
  if (type === "TUG") {
    const w = (st.tug as TugState | undefined)?.winner ?? null;
    const [a, b] = (config.teamIds ?? []) as [string, string];
    if (!a || !b) return [];
    return [
      { teamId: a, score: w === "A" ? 100 : w === null ? 50 : 0, rank: w === "A" || w === null ? 1 : 2, isWinner: w === "A" },
      { teamId: b, score: w === "B" ? 100 : w === null ? 50 : 0, rank: w === "B" || w === null ? 1 : 2, isWinner: w === "B" },
    ];
  }
  if (type === "RACE" && st.race) return raceStandings(st.race as RaceState).map((r) => ({ teamId: r.id, score: placePoints(r.rank), rank: r.rank, isWinner: r.rank === 1 }));
  return [];
}

export interface ImportPlan {
  ok: true; total: number; fresh: ImportRow[]; duplicates: { line: number; text: string }[]; errors: ImportIssue[]; newCategories: string[];
}
/** The CSV import plan: the good new rows, the duplicates (in the file or already in the bank), the bad lines and the categories to create. */
export function planImport(csv: string, haveKeys: Set<string>, categoryNames: string[]): ImportPlan | Extract<ParsedImport, { ok: false }> {
  const p = parseQuestions(csv);
  if (!p.ok) return p;
  const duplicates = [...p.duplicates];
  const fresh = p.rows.filter((r) => { if (haveKeys.has(questionKey(r.level, r.text))) { duplicates.push({ line: r.line, text: r.text.slice(0, 60) }); return false; } return true; });
  const known = new Set(categoryNames.map((n) => n.toLowerCase()));
  const newCategories: string[] = [];
  for (const r of fresh) if (!known.has(r.category.toLowerCase()) && !newCategories.some((n) => n.toLowerCase() === r.category.toLowerCase())) newCategories.push(r.category);
  duplicates.sort((a, b) => a.line - b.line);
  return { ok: true, total: p.total, fresh, duplicates, errors: p.errors, newCategories };
}
