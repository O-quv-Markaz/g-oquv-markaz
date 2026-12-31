/**
 * Sunday competitions: pure game logic (no database, no browser). Everything the game screens and the server both need:
 * score calculation, ranking, winner, question selection, team splitting, tug of war, race and the wheel.
 */
export const LEVELS = ["BEGINNER", "ELEMENTARY", "PRE_INTERMEDIATE", "INTERMEDIATE"] as const;
export type Level = (typeof LEVELS)[number];
export const GAME_TYPES = ["JEOPARDY", "TUG", "RACE", "WHEEL"] as const;
export type GameType = (typeof GAME_TYPES)[number];
export const CELL_POINTS = [100, 200, 300, 400, 500] as const;
export const TEAM_COLORS = ["#6c5ce7", "#ff6b6b", "#00b894", "#fdcb6e", "#0984e3", "#e84393", "#e17055", "#00cec9", "#636e72"] as const;

export const isLevel = (v: unknown): v is Level => typeof v === "string" && (LEVELS as readonly string[]).includes(v);

/** A random integer in [0, n) that tests can replace. */
export type Rng = (n: number) => number;
export const defaultRng: Rng = (n) => {
  if (n <= 1) return 0;
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! % n;
};

export function shuffle<T>(items: readonly T[], rng: Rng = defaultRng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) { const j = rng(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

// ───────── scores and ranking ─────────

export interface Standing { id: string; score: number; rank: number; isWinner: boolean }

/** Equal scores share a place (1, 1, 3); everyone on the top place wins (a tie has two winners). With no points at all nobody wins. */
export function rankTeams(teams: { id: string; score: number }[]): Standing[] {
  const sorted = [...teams].sort((a, b) => b.score - a.score);
  const top = sorted[0]?.score ?? 0;
  let rank = 0;
  return sorted.map((t, i) => {
    if (i === 0 || t.score !== sorted[i - 1]!.score) rank = i + 1;
    return { id: t.id, score: t.score, rank, isWinner: rank === 1 && top > 0 };
  });
}

/** Add points to a team. A wrong answer may subtract (only when `allowNegative`); a score never goes below 0 unless the admin allows it. */
export function applyScore(current: number, delta: number, opts: { allowNegative?: boolean } = {}): number {
  const next = current + Math.trunc(delta);
  return opts.allowNegative ? next : Math.max(0, next);
}

/** The competition score: the team's starting score plus what it earned in every game. */
export function competitionTotals(teams: { id: string; startScore: number }[], results: { teamId: string; score: number }[]): { id: string; score: number }[] {
  return teams.map((t) => ({ id: t.id, score: t.startScore + results.filter((r) => r.teamId === t.id).reduce((s, r) => s + r.score, 0) }));
}

/** Points a team earns in a finished game for its place (tug of war: 100 / 0, a tie 50 each; race and wheel: by place). */
export const PLACE_POINTS = [100, 70, 50, 35, 20, 10] as const;
export const placePoints = (rank: number): number => PLACE_POINTS[Math.min(Math.max(rank, 1), PLACE_POINTS.length) - 1]!;

// ───────── teams ─────────

export type TeamError = "tooFewTeams" | "tooManyTeams" | "duplicateStudent" | "emptyName" | "duplicateName";

/** One student may be in one team only. Returns the first problem found, or null. */
export function checkTeams(teams: { name: string; studentIds: string[] }[]): TeamError | null {
  if (teams.length < 2) return "tooFewTeams";
  if (teams.length > 9) return "tooManyTeams";
  const names = new Set<string>();
  const seen = new Set<string>();
  for (const t of teams) {
    const n = t.name.trim().toLowerCase();
    if (!n) return "emptyName";
    if (names.has(n)) return "duplicateName";
    names.add(n);
    for (const id of t.studentIds) { if (seen.has(id)) return "duplicateStudent"; seen.add(id); }
  }
  return null;
}

/** Random split: shuffled, dealt round-robin, so the teams never differ by more than one student. */
export function splitRandom<T>(students: readonly T[], teamCount: number, rng: Rng = defaultRng): T[][] {
  const n = Math.max(1, Math.floor(teamCount));
  const teams: T[][] = Array.from({ length: n }, () => []);
  shuffle(students, rng).forEach((s, i) => teams[i % n]!.push(s));
  return teams;
}

// ───────── question selection ─────────

export interface PickQuestion { id: string; categoryId: string; level: string; points: number; difficulty: number }

/** Candidates of a competition: its level only, optionally some categories. */
export function eligibleQuestions<Q extends PickQuestion>(all: readonly Q[], level: string, categoryIds?: readonly string[]): Q[] {
  return all.filter((q) => q.level === level && (!categoryIds || categoryIds.length === 0 || categoryIds.includes(q.categoryId)));
}

export interface BoardCell { questionId: string; points: number; used: boolean; bonus: boolean }
export interface BoardColumn { categoryId: string; cells: BoardCell[] }
export type BoardResult = { ok: true; board: BoardColumn[] } | { ok: false; code: "notEnoughCategories" | "notEnoughQuestions"; missing?: { categoryId: string; points: number }[] };

/**
 * Jeopardy board: the chosen categories (4-6) x the chosen point rows; every cell is one question of that category and exactly that point value.
 * No question appears twice. One hidden cell may be a double-points bonus.
 */
export function buildBoard<Q extends PickQuestion>(all: readonly Q[], o: { level: string; categoryIds: string[]; rows?: number; bonus?: boolean }, rng: Rng = defaultRng): BoardResult {
  const cats = [...new Set(o.categoryIds)];
  if (cats.length < 2 || cats.length > 6) return { ok: false, code: "notEnoughCategories" };
  const rows = CELL_POINTS.slice(0, Math.min(Math.max(o.rows ?? 5, 1), 5));
  const pool = eligibleQuestions(all, o.level, cats);
  const missing: { categoryId: string; points: number }[] = [];
  const board: BoardColumn[] = cats.map((categoryId) => ({
    categoryId,
    cells: rows.map((points) => {
      const options = pool.filter((q) => q.categoryId === categoryId && q.points === points);
      if (options.length === 0) { missing.push({ categoryId, points }); return { questionId: "", points, used: false, bonus: false }; }
      return { questionId: options[rng(options.length)]!.id, points, used: false, bonus: false };
    }),
  }));
  if (missing.length) return { ok: false, code: "notEnoughQuestions", missing };
  if (o.bonus) { const c = board[rng(board.length)]!; c.cells[rng(c.cells.length)]!.bonus = true; }
  return { ok: true, board };
}

/** A queue of distinct questions for tug of war and race (race: mixed difficulties). Fewer than `count` if the bank is short. */
export function pickQueue<Q extends PickQuestion>(all: readonly Q[], o: { level: string; categoryIds?: string[]; count: number }, rng: Rng = defaultRng): Q[] {
  return shuffle(eligibleQuestions(all, o.level, o.categoryIds), rng).slice(0, Math.max(0, o.count));
}

// ───────── Jeopardy ─────────

export interface JeopardyState { board: BoardColumn[]; scores: Record<string, number>; open?: { col: number; row: number } }

/** Points a cell is worth: a bonus cell doubles. */
export const cellValue = (c: BoardCell): number => (c.bonus ? c.points * 2 : c.points);

/** The team answered correctly (+value) or wrongly (-value only when `penalty`). Closes the cell. */
export function jeopardyAnswer(s: JeopardyState, col: number, row: number, teamId: string | null, correct: boolean, penalty: boolean): JeopardyState {
  const cell = s.board[col]?.cells[row];
  if (!cell || cell.used) return s;
  const scores = { ...s.scores };
  if (teamId && correct) scores[teamId] = applyScore(scores[teamId] ?? 0, cellValue(cell));
  if (teamId && !correct && penalty) scores[teamId] = applyScore(scores[teamId] ?? 0, -cellValue(cell));
  const board = s.board.map((c, ci) => (ci === col ? { ...c, cells: c.cells.map((x, ri) => (ri === row ? { ...x, used: true } : x)) } : c));
  return { board, scores };
}

export const boardFinished = (b: BoardColumn[]): boolean => b.every((c) => c.cells.every((x) => x.used));

// ───────── Tug of war ─────────

/** position: negative = team A pulled it, positive = team B. `steps` = how far the marker must go to win. */
export interface TugState { position: number; steps: number; questions: number; asked: number; finished: boolean; winner: "A" | "B" | null }

export function newTug(steps: number, questions: number): TugState {
  return { position: 0, steps: Math.max(1, Math.floor(steps)), questions: Math.max(1, Math.floor(questions)), asked: 0, finished: false, winner: null };
}

/** The team that answered first correctly pulls the marker one step. Reaching the line wins; after the last question the nearer team wins (centre = tie). */
export function tugPull(s: TugState, team: "A" | "B" | null): TugState {
  if (s.finished) return s;
  const position = team === "A" ? s.position - 1 : team === "B" ? s.position + 1 : s.position;
  const asked = s.asked + 1;
  const reached = Math.abs(position) >= s.steps;
  const outOfQuestions = asked >= s.questions;
  if (!reached && !outOfQuestions) return { ...s, position, asked };
  const winner = position < 0 ? "A" : position > 0 ? "B" : null;
  return { ...s, position, asked, finished: true, winner };
}

/** The marker's place on the rope, 0 (A's end) .. 100 (B's end). */
export const tugPercent = (s: TugState): number => 50 + (s.position / s.steps) * 50;

// ───────── Race ─────────

export interface RaceState { finish: number; distance: Record<string, number>; order: string[]; asked: number }

/** Harder question = more distance: difficulty 1/2/3 moves 1/2/3 steps. */
export const raceSteps = (difficulty: number): number => Math.min(3, Math.max(1, Math.floor(difficulty)));

export function newRace(teamIds: string[], finish: number): RaceState {
  return { finish: Math.max(1, Math.floor(finish)), distance: Object.fromEntries(teamIds.map((id) => [id, 0])), order: [], asked: 0 };
}

/** The team answered correctly: moves forward; first over the line takes 1st place, the next 2nd... */
export function raceAdvance(s: RaceState, teamId: string, difficulty: number): RaceState {
  if (!(teamId in s.distance) || s.order.includes(teamId)) return s;
  const d = Math.min(s.finish, (s.distance[teamId] ?? 0) + raceSteps(difficulty));
  const order = d >= s.finish ? [...s.order, teamId] : s.order;
  return { ...s, distance: { ...s.distance, [teamId]: d }, order, asked: s.asked + 1 };
}

export const raceFinished = (s: RaceState): boolean => s.order.length >= Math.max(1, Object.keys(s.distance).length - 1);

/** Final places: those who crossed the line in order, then the rest by distance (equal distance = same place). */
export function raceStandings(s: RaceState): { id: string; rank: number }[] {
  const ids = Object.keys(s.distance);
  const rest = ids.filter((id) => !s.order.includes(id)).sort((a, b) => (s.distance[b] ?? 0) - (s.distance[a] ?? 0));
  const out: { id: string; rank: number }[] = s.order.map((id, i) => ({ id, rank: i + 1 }));
  let rank = s.order.length;
  rest.forEach((id, i) => {
    if (i === 0 || s.distance[id] !== s.distance[rest[i - 1]!]) rank = s.order.length + i + 1;
    out.push({ id, rank });
  });
  return out;
}

// ───────── Wheel ─────────

/** The server-side choice: a fair random index. */
export function spinWheel(count: number, rng: Rng = defaultRng): number {
  if (count <= 0) return -1;
  return rng(count);
}

/**
 * The angle (degrees, clockwise, always growing) the wheel is rotated to so that slice `index` of `count` ends under the pointer at the top.
 * `turns` full rotations are added for the show; `from` is the current angle so the wheel never spins backwards.
 */
export function wheelAngle(index: number, count: number, from = 0, turns = 5, jitter = 0.5): number {
  const slice = 360 / count;
  const centre = (index + Math.min(0.9, Math.max(0.1, jitter))) * slice;
  const target = 360 - centre; // slice centre moves to the top
  const base = Math.ceil(from / 360) * 360;
  return base + turns * 360 + target;
}

/** The slice that is under the pointer at a given angle (the inverse of `wheelAngle`). */
export function sliceAt(angle: number, count: number): number {
  const slice = 360 / count;
  const a = (((360 - (angle % 360)) % 360) + 360) % 360;
  return Math.min(count - 1, Math.floor(a / slice));
}

/** Remove the chosen item (when the admin asked for it); the list otherwise stays as it was. */
export function removeItem<T>(items: readonly T[], index: number, remove: boolean): T[] {
  return remove ? items.filter((_, i) => i !== index) : [...items];
}

// ───────── book questions ─────────

export interface BookWordIn { id: string; word: string; phonetic: string; pos: string }
export interface MadeQuestion { text: string; answer: string; kind: "TRANSCRIPTION" | "SPELLING" | "BLANK" | "POS"; sourceKey: string; points: number; difficulty: number }

const POS_NAME: Record<string, string> = { n: "noun", noun: "noun", v: "verb", verb: "verb", adj: "adjective", adjective: "adjective", adv: "adverb", adverb: "adverb", prep: "preposition", preposition: "preposition", pron: "pronoun", conj: "conjunction" };

/**
 * Questions from a unit's word list (a unit gives words, transcription and part of speech, no meanings):
 *  TRANSCRIPTION: the word is shown, the answer is how it is read; SPELLING: the transcription is shown, the answer is the word;
 *  POS: which part of speech; BLANK: a story sentence with the word blanked out. Points follow the difficulty.
 */
export function questionsFromWords(book: number | string, unit: number, words: BookWordIn[], sentenceFor: (word: string) => string | null): MadeQuestion[] {
  const out: MadeQuestion[] = [];
  for (const w of words) {
    const key = (k: string) => `book:${book}:${unit}:${w.id}:${k}`;
    if (w.phonetic) {
      out.push({ text: `How do we read "${w.word}"?`, answer: w.phonetic, kind: "TRANSCRIPTION", sourceKey: key("tr"), points: 200, difficulty: 2 });
      out.push({ text: `Which word is this? ${w.phonetic}`, answer: w.word, kind: "SPELLING", sourceKey: key("sp"), points: 300, difficulty: 2 });
    }
    const pos = POS_NAME[w.pos.toLowerCase().replace(/\./g, "")];
    if (pos) out.push({ text: `Part of speech: "${w.word}"`, answer: pos, kind: "POS", sourceKey: key("pos"), points: 100, difficulty: 1 });
    const s = sentenceFor(w.word);
    if (s) out.push({ text: s, answer: w.word, kind: "BLANK", sourceKey: key("bl"), points: 400, difficulty: 3 });
  }
  return out;
}

/** Replace the word (and its simple forms) in a sentence by a blank; null when the word is not in it. */
export function blankOut(sentence: string, word: string): string | null {
  const esc = word.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const re = new RegExp(`\\b${esc}(?:s|es|ed|ing|d)?\\b`, "i");
  return re.test(sentence) ? sentence.replace(re, "_____") : null;
}
