import { LEVELS, type Level } from "./game-core";

/**
 * CSV import of game questions (pure: no database, no browser; the server and the tests use the same code).
 * Columns: category, level, question, answer, options, difficulty  (+ optional points).
 *  options: wrong answers separated by |, may be empty; difficulty 1-5, empty = 1; points 100-500 in steps of 100, empty = difficulty x 100.
 * Comma or semicolon (Excel in some regions) as the separator, quotes allowed, a UTF-8 BOM is ignored.
 */
export const IMPORT_MAX_BYTES = 1_000_000;
export const IMPORT_MAX_ROWS = 2000;
export const REQUIRED_COLUMNS = ["category", "level", "question", "answer"] as const;
export const SAMPLE_CSV = [
  "category,level,question,answer,options,difficulty",
  'Vocabulary,BEGINNER,"What is the opposite of ""big""?",small,large|tall|huge,1',
  "Grammar,ELEMENTARY,She ___ to school every day.,goes,go|going|gone,2",
  "Spelling,PRE_INTERMEDIATE,Spell the word: Wednesday,W-E-D-N-E-S-D-A-Y,,3",
  "Idioms,INTERMEDIATE,What does 'break the ice' mean?,To start a conversation in a friendly way,To destroy something|To feel cold,4",
  "",
].join("\n");

export type ImportErrorCode = "category" | "level" | "question" | "answer" | "difficulty" | "points" | "tooLong" | "columns";
export interface ImportRow { line: number; category: string; level: Level; text: string; answer: string; options: string[]; difficulty: number; points: number }
export interface ImportIssue { line: number; code: ImportErrorCode; text: string }
export type ParsedImport =
  | { ok: false; code: "empty" | "missingHeader" | "tooLarge" | "tooManyRows"; missing?: string[] }
  | { ok: true; rows: ImportRow[]; errors: ImportIssue[]; duplicates: { line: number; text: string }[]; total: number };

/** Records with the line number they start on. A quoted field may hold the separator, quotes ("") and line breaks. */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const text = input.replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = "", quoted = false, line = 1, start = 1, any = false;
  const endCell = () => { cells.push(cell); cell = ""; };
  const endRecord = () => { endCell(); if (cells.some((c) => c.trim() !== "")) out.push({ line: start, cells }); cells = []; any = false; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else { if (ch === "\n") line++; cell += ch; }
    } else if (ch === '"' && cell === "") { quoted = true; any = true; }
    else if (ch === delim) { endCell(); any = true; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; endRecord(); line++; start = line; }
    else { cell += ch; any = true; }
  }
  if (any || cell !== "" || cells.length) endRecord();
  return out;
}

export const normLevel = (s: string): Level | null => {
  const v = s.trim().toUpperCase().replace(/[\s-]+/g, "_");
  return (LEVELS as readonly string[]).includes(v) ? (v as Level) : null;
};
/** The key of "the same question": the same text (spaces and case ignored) at the same level. */
export const questionKey = (level: string, text: string) => `${level}|${text.trim().replace(/\s+/g, " ").toLowerCase()}`;

export function parseQuestions(input: string): ParsedImport {
  if (input.length > IMPORT_MAX_BYTES) return { ok: false, code: "tooLarge" };
  const recs = parseCsv(input);
  if (recs.length === 0) return { ok: false, code: "empty" };
  const head = recs[0]!.cells.map((c) => c.trim().toLowerCase());
  const missing = REQUIRED_COLUMNS.filter((c) => !head.includes(c));
  if (missing.length) return { ok: false, code: "missingHeader", missing };
  const col = (name: string) => head.indexOf(name);
  const idx = { category: col("category"), level: col("level"), question: col("question"), answer: col("answer"), options: col("options"), difficulty: col("difficulty"), points: col("points") };
  const body = recs.slice(1);
  if (body.length > IMPORT_MAX_ROWS) return { ok: false, code: "tooManyRows" };
  const rows: ImportRow[] = [], errors: ImportIssue[] = [], duplicates: { line: number; text: string }[] = [];
  const seen = new Set<string>();
  for (const r of body) {
    const get = (i: number) => (i >= 0 ? (r.cells[i] ?? "").trim().replace(/[ \t]+/g, " ") : "");
    const text = get(idx.question), snippet = text.slice(0, 60);
    const bad = (code: ImportErrorCode) => errors.push({ line: r.line, code, text: snippet });
    if (r.cells.length > head.length && r.cells.slice(head.length).some((c) => c.trim())) { bad("columns"); continue; }
    const category = get(idx.category), level = normLevel(get(idx.level)), answer = get(idx.answer);
    const options = get(idx.options).split("|").map((o) => o.trim()).filter(Boolean);
    const dRaw = get(idx.difficulty), pRaw = get(idx.points);
    const difficulty = dRaw === "" ? 1 : /^\d+$/.test(dRaw) ? Number(dRaw) : NaN;
    const points = pRaw === "" ? difficulty * 100 : /^\d+$/.test(pRaw) ? Number(pRaw) : NaN;
    if (!category) { bad("category"); continue; }
    if (!level) { bad("level"); continue; }
    if (!text) { bad("question"); continue; }
    if (!answer) { bad("answer"); continue; }
    if (!(difficulty >= 1 && difficulty <= 5)) { bad("difficulty"); continue; }
    if (!(points >= 100 && points <= 500 && points % 100 === 0)) { bad("points"); continue; }
    if (category.length > 40 || text.length > 500 || answer.length > 300 || options.length > 10 || options.some((o) => o.length > 100)) { bad("tooLong"); continue; }
    const key = questionKey(level, text);
    if (seen.has(key)) { duplicates.push({ line: r.line, text: snippet }); continue; }
    seen.add(key);
    rows.push({ line: r.line, category, level, text, answer, options, difficulty, points });
  }
  return { ok: true, rows, errors, duplicates, total: body.length };
}
