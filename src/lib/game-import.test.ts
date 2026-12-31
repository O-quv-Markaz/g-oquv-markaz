import { describe, expect, it } from "vitest";
import { SAMPLE_CSV, normLevel, parseCsv, parseQuestions } from "./game-import";

const H = "category,level,question,answer,options,difficulty\n";
const ok = (csv: string) => { const r = parseQuestions(csv); if (!r.ok) throw new Error(r.code); return r; };

describe("CSV reading", () => {
  it("handles quotes, doubled quotes, commas and line breaks inside a field, CRLF and a BOM", () => {
    const rows = parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\r\n"two\nlines",z\r\n');
    expect(rows.map((r) => r.cells)).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["two\nlines", "z"]]);
    expect(rows.map((r) => r.line)).toEqual([1, 2, 3]);
  });
  it("accepts a semicolon as the separator (Excel) and skips blank lines", () => {
    expect(parseCsv("a;b\n\n1;2\n").map((r) => r.cells)).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("level names are forgiving", () => {
    expect([normLevel("beginner"), normLevel("Pre-Intermediate"), normLevel("pre intermediate"), normLevel("expert")]).toEqual(["BEGINNER", "PRE_INTERMEDIATE", "PRE_INTERMEDIATE", null]);
  });
});

describe("import check", () => {
  it("the sample file is fully valid", () => {
    const r = ok(SAMPLE_CSV);
    expect(r.rows).toHaveLength(4); expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ category: "Vocabulary", level: "BEGINNER", text: 'What is the opposite of "big"?', answer: "small", options: ["large", "tall", "huge"], difficulty: 1, points: 100 });
    expect(r.rows[2]!.options).toEqual([]); // empty options are fine
    expect(r.rows[3]).toMatchObject({ difficulty: 4, points: 400 });
  });
  it("empty difficulty is 1, points follow the difficulty unless given", () => {
    const r = ok(`${H}Grammar,BEGINNER,Q1,A1,,\nGrammar,BEGINNER,Q2,A2,,5\n`);
    expect(r.rows.map((x) => [x.difficulty, x.points])).toEqual([[1, 100], [5, 500]]);
    const p = ok("category,level,question,answer,points\nGrammar,BEGINNER,Q1,A1,300\nGrammar,BEGINNER,Q2,A2,250\n");
    expect(p.rows[0]).toMatchObject({ points: 300, difficulty: 1 });
    expect(p.errors.map((e) => [e.line, e.code])).toEqual([[3, "points"]]);
  });
  it("reports the line of every bad row and still returns the good ones", () => {
    const r = ok(`${H}Grammar,BEGINNER,Good one,yes,,1
,BEGINNER,No category,yes,,1
Grammar,HARD,Bad level,yes,,1
Grammar,BEGINNER,,no question,,1
Grammar,BEGINNER,No answer,,,1
Grammar,BEGINNER,Bad difficulty,yes,,6
Grammar,BEGINNER,Text difficulty,yes,,easy
Grammar,BEGINNER,Too many cells,yes,,1,extra
Idioms,Elementary,Another good one,yes,a|b,3
`);
    expect(r.total).toBe(9);
    expect(r.rows.map((x) => x.line)).toEqual([2, 10]);
    expect(r.errors.map((e) => [e.line, e.code])).toEqual([[3, "category"], [4, "level"], [5, "question"], [6, "answer"], [7, "difficulty"], [8, "difficulty"], [9, "columns"]]);
  });
  it("line numbers stay right after a multi-line field", () => {
    const r = ok(`${H}Grammar,BEGINNER,"two\nlines",yes,,1\nGrammar,NOPE,Bad,yes,,1\n`);
    expect(r.errors.map((e) => e.line)).toEqual([4]);
  });
  it("the same question + level twice in the file: the second is a duplicate, another level is not", () => {
    const r = ok(`${H}Grammar,BEGINNER,Same  question?,a,,1\nVocabulary,BEGINNER,same question?,b,,2\nGrammar,ELEMENTARY,Same question?,a,,1\n`);
    expect(r.rows.map((x) => x.line)).toEqual([2, 4]);
    expect(r.duplicates.map((d) => d.line)).toEqual([3]);
  });
  it("refuses a file with a missing column, an empty file and a huge file", () => {
    expect(parseQuestions("category,level,question\nA,BEGINNER,Q\n")).toMatchObject({ ok: false, code: "missingHeader", missing: ["answer"] });
    expect(parseQuestions("   \n\n")).toMatchObject({ ok: false, code: "empty" });
    expect(parseQuestions("x".repeat(1_000_001))).toMatchObject({ ok: false, code: "tooLarge" });
    expect(parseQuestions(H + "Grammar,BEGINNER,Q,A,,1\n".repeat(2001))).toMatchObject({ ok: false, code: "tooManyRows" });
  });
});
