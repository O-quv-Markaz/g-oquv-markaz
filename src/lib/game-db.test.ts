import { execSync } from "node:child_process";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { can } from "./permissions";
import { createTestSchema } from "../test/test-db";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const testDb = createTestSchema("games");
process.env.DATABASE_URL = testDb.url;

type Db = typeof import("./db")["db"];
let db: Db, G: typeof import("./game-db");
let n = 0; const phone = () => `+99890991${String(++n).padStart(4, "0")}`;
const mk = (role: string, name: string) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phone(), passwordHash: "x" } });
const who = (u: { id: string; role: string }) => ({ id: u.id, role: u.role });
let admin: any, teacher: any, other: any, student: any, s: any[] = [], catId = "", catId2 = "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; G = await import("./game-db");
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher"); other = await mk("TEACHER", "Other"); student = await mk("STUDENT", "Stu");
  for (let i = 0; i < 6; i++) s.push(await mk("STUDENT", `Pupil ${i}`));
  const g = await db.group.create({ data: { name: "G1", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  const g2 = await db.group.create({ data: { name: "G2", teacherId: other.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  for (const p of s.slice(0, 4)) await db.enrollment.create({ data: { studentId: p.id, groupId: g.id } });
  for (const p of s.slice(4)) await db.enrollment.create({ data: { studentId: p.id, groupId: g2.id } });
  const cats = await db.gameCategory.findMany({ orderBy: { order: "asc" } });
  catId = cats[0]!.id; catId2 = cats[1]!.id;
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); });

const q = (categoryId: string, points: number, i: number, level = "BEGINNER") => ({ categoryId, level, difficulty: 1, points, text: `Q${i} ${points}`, answer: `A${i}` });
async function bank(u = admin) { let i = 0; for (const c of [catId, catId2]) for (const p of [100, 200]) await G.saveQuestion(who(u), q(c, p, ++i)); }
const day = "2027-05-09";

describe("permissions", () => {
  it("admin and the teacher manage, a student, a parent and nobody do not", () => {
    expect(can(who(admin), "game:manage")).toBe(true);
    expect(can(who(teacher), "game:manage")).toBe(true);
    expect(can(who(teacher), "game:manage", { createdById: other.id })).toBe(false); // somebody else's competition
    expect(can(who(student), "game:manage")).toBe(false);
    expect(can({ id: "p", role: "PARENT" }, "game:manage")).toBe(false);
    expect(can({ id: "p", role: "PARENT" }, "game:view")).toBe(false);
    expect(can(who(student), "game:view")).toBe(true);
    expect(can(null, "game:manage")).toBe(false);
    expect(can({ ...who(teacher), status: "INACTIVE" }, "game:manage")).toBe(false);
  });
  it("a student gets no questions, categories or competitions to manage", async () => {
    expect(await G.listQuestions(who(student))).toEqual([]);
    expect(await G.listCategories(who(student))).toEqual([]);
    expect(await G.createCompetition(who(student), { title: "x", date: day, description: "", level: "BEGINNER" })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await G.saveQuestion(who(student), q(catId, 100, 1))).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("question bank and categories", () => {
  it("has the built-in categories, accepts a new one once, and a teacher edits only their own question", async () => {
    expect((await G.listCategories(who(admin))).map((c) => c.name)).toContain("Daily English");
    expect(await G.addCategory(who(teacher), "Phrasal verbs")).toMatchObject({ ok: true });
    expect(await G.addCategory(who(teacher), "phrasal VERBS")).toMatchObject({ ok: false, code: "exists" });
    const mine = await G.saveQuestion(who(teacher), q(catId, 100, 90));
    expect(mine.ok).toBe(true);
    const adminQ = await G.saveQuestion(who(admin), q(catId, 100, 91));
    if (!mine.ok || !adminQ.ok) throw new Error("save");
    expect(await G.saveQuestion(who(teacher), { ...q(catId, 100, 91), id: adminQ.id })).toMatchObject({ ok: false, code: "forbidden" });
    expect(await G.deleteQuestion(who(teacher), adminQ.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await G.deleteQuestion(who(teacher), mine.id)).toMatchObject({ ok: true });
  });
  it("makes questions from the units of a book once, never twice", async () => {
    const me = await db.pictureBook.create({ data: { title: "Essential 1", originalName: "b.docx", pages: 1, sizeBytes: 1, number: 1, createdById: admin.id } });
    await db.bookSection.create({ data: { bookId: me.id, unit: 1, wordList: "", storyText: "We sailed the boat to the harbor. It was big.", words: { create: [{ word: "boat", phonetic: "/bəʊt/", pos: "n.", order: 0 }, { word: "sail", phonetic: "/seɪl/", pos: "v.", order: 1 }] } } });
    await db.bookSection.create({ data: { bookId: me.id, unit: 2, wordList: "", storyText: "", words: { create: [{ word: "cat", phonetic: "/kæt/", pos: "n.", order: 0 }] } } });
    const opts = { bookId: me.id, levelFrom: 1, levelTo: 2, level: "BEGINNER", categoryId: catId };
    const r1 = await G.generateFromBook(who(admin), opts);
    expect(r1).toMatchObject({ ok: true, created: 11, skipped: 0 });
    expect(await G.generateFromBook(who(admin), opts)).toMatchObject({ ok: true, created: 0, skipped: 11 });
    const blank = await db.gameQuestion.findFirstOrThrow({ where: { kind: "BLANK", answer: "boat" } });
    expect(blank.text).toBe("We sailed the _____ to the harbor.");
    expect(await G.generateFromBook(who(admin), { ...opts, levelFrom: 9, levelTo: 9 })).toMatchObject({ ok: false, code: "noWords" });
    expect(await G.generateFromBook(who(student), opts)).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("CSV import", () => {
  const csv = (rows: string[]) => `category,level,question,answer,options,difficulty\n${rows.join("\n")}\n`;
  const file = csv(["Brand New Topic,BEGINNER,Import Q one,a,b|c,2", "Grammar,BEGINNER,Import Q two,a,,", "Grammar,NOPE,Broken row,a,,1", "grammar,BEGINNER,import q two,again,,1"]);
  it("a student cannot import, a check saves nothing", async () => {
    expect(await G.importQuestions(who(student), file, true)).toMatchObject({ ok: false, code: "forbidden" });
    const r = await G.importQuestions(who(teacher), file, false);
    expect(r).toMatchObject({ ok: true, committed: false, total: 4, valid: 2, created: 0, newCategories: ["Brand New Topic"] });
    expect(await db.gameQuestion.count({ where: { text: { startsWith: "Import Q" } } })).toBe(0);
    expect(await db.gameCategory.count({ where: { name: "Brand New Topic" } })).toBe(0);
  });
  it("saves the good rows, creates the category, reports the bad line and the duplicate", async () => {
    const r = await G.importQuestions(who(teacher), file, true);
    expect(r).toMatchObject({ ok: true, committed: true, created: 2 });
    if (!r.ok) return;
    expect(r.errors.map((e) => e.line)).toEqual([4]);
    expect(r.duplicates.map((d) => d.line)).toEqual([5]);
    const q = await db.gameQuestion.findFirstOrThrow({ where: { text: "Import Q one" }, include: { category: true } });
    expect(q).toMatchObject({ level: "BEGINNER", difficulty: 2, points: 200, answer: "a", options: '["b","c"]', createdById: teacher.id });
    expect(q.category.name).toBe("Brand New Topic");
    expect((await db.gameQuestion.findFirstOrThrow({ where: { text: "Import Q two" }, include: { category: true } })).category.name).toBe("Grammar"); // an existing category is reused, not repeated
    expect(await db.gameCategory.count({ where: { name: { equals: "grammar", mode: "insensitive" } } })).toBe(1);
  });
  it("importing the same file again adds nothing (question + level already there)", async () => {
    const r = await G.importQuestions(who(admin), file, true);
    expect(r).toMatchObject({ ok: true, created: 0, valid: 0 });
    if (r.ok) expect(r.duplicates.map((d) => d.line)).toEqual([2, 3, 5]);
    expect(await db.gameQuestion.count({ where: { text: "Import Q one" } })).toBe(1);
    // the same text at ANOTHER level is a different question
    expect(await G.importQuestions(who(admin), csv(["Grammar,ELEMENTARY,Import Q two,a,,1"]), true)).toMatchObject({ ok: true, created: 1 });
  });
  it("a file with a wrong header changes nothing", async () => {
    expect(await G.importQuestions(who(admin), "foo,bar\n1,2\n", true)).toMatchObject({ ok: false, code: "missingHeader" });
  });
});

describe("a whole competition", () => {
  let compId = "";
  it("validates teams: one student one team, a teacher only uses their own students", async () => {
    await bank();
    const c = await G.createCompetition(who(teacher), { title: "Sunday cup", date: day, description: "", level: "BEGINNER" });
    if (!c.ok) throw new Error("create"); compId = c.id;
    const team = (name: string, ids: string[]) => ({ name, color: "#ff0000", startScore: 0, studentIds: ids });
    expect(await G.saveTeams(who(teacher), compId, [team("A", [s[0].id, s[1].id]), team("B", [s[1].id])])).toMatchObject({ ok: false, code: "duplicateStudent" });
    expect(await G.saveTeams(who(teacher), compId, [team("A", [s[0].id]), team("B", [s[4].id])])).toMatchObject({ ok: false, code: "notTeacherStudent" }); // s[4] is in another teacher's group
    expect(await G.saveTeams(who(teacher), compId, [team("A", [s[0].id])])).toMatchObject({ ok: false, code: "tooFewTeams" });
    expect(await G.saveTeams(who(other), compId, [team("A", [s[4].id]), team("B", [s[5].id])])).toMatchObject({ ok: false, code: "forbidden" }); // not their competition
    expect(await G.saveTeams(who(teacher), compId, [{ ...team("Red", [s[0].id, s[1].id]), startScore: 10 }, team("Blue", [s[2].id, s[3].id])])).toMatchObject({ ok: true });
    expect(await db.gameTeamMember.count({ where: { competitionId: compId } })).toBe(4);
    // the database itself refuses a student in two teams
    const t = await db.gameTeam.findMany({ where: { competitionId: compId } });
    await expect(db.gameTeamMember.create({ data: { competitionId: compId, teamId: t[1]!.id, studentId: s[0].id } })).rejects.toThrow();
  });
  it("plays a Jeopardy board, a tug of war, a race and a wheel, then finishes with the right winner", async () => {
    const teams = await db.gameTeam.findMany({ where: { competitionId: compId }, orderBy: { order: "asc" } });
    const [red, blue] = teams as [typeof teams[0], typeof teams[0]];
    expect(await G.createMatch(who(teacher), compId, { type: "JEOPARDY", categoryIds: [catId, catId2], rows: 2, bonus: true, penalty: false, timer: 10 })).toMatchObject({ ok: true });
    const jm = await db.gameMatch.findFirstOrThrow({ where: { competitionId: compId, type: "JEOPARDY" } });
    expect(await G.createMatch(who(teacher), compId, { type: "JEOPARDY", categoryIds: [catId, "nope"], rows: 5, bonus: false, penalty: false, timer: 0 })).toMatchObject({ ok: false });
    expect(await G.getMatchForPlay(who(student), jm.id)).toBeNull(); // answers are staff only
    expect(await G.getMatchForPlay(who(other), jm.id)).toBeNull();
    const play = await G.getMatchForPlay(who(teacher), jm.id);
    expect(Object.values(play!.questions)).toHaveLength(4);
    // red wins every cell
    const st = JSON.parse(jm.state) as { board: { cells: { points: number; bonus: boolean; used: boolean }[] }[]; scores: Record<string, number> };
    const total = st.board.flatMap((c) => c.cells).reduce((s2, c) => s2 + (c.bonus ? c.points * 2 : c.points), 0);
    st.board.forEach((c) => c.cells.forEach((x) => { x.used = true; }));
    st.scores = { [red!.id]: total, [blue!.id]: 100 };
    expect(await G.finishMatch(who(teacher), jm.id, st)).toMatchObject({ ok: true });
    expect(await G.finishMatch(who(teacher), jm.id, st)).toMatchObject({ ok: false, code: "locked" });
    const res = await db.gameMatchResult.findMany({ where: { matchId: jm.id }, orderBy: { rank: "asc" } });
    expect(res.map((r) => [r.teamId, r.rank, r.isWinner])).toEqual([[red!.id, 1, true], [blue!.id, 2, false]]);

    // tug of war: blue pulls to the line
    const tug = await G.createMatch(who(teacher), compId, { type: "TUG", teamIds: [red!.id, blue!.id], questions: 3, steps: 2, categoryIds: [], timer: 0 });
    if (!tug.ok) throw new Error("tug");
    expect(await G.finishMatch(who(teacher), tug.id, { tug: { winner: "B" } })).toMatchObject({ ok: true });
    expect((await db.gameMatchResult.findMany({ where: { matchId: tug.id } })).map((r) => [r.teamId === blue!.id, r.score])).toEqual(expect.arrayContaining([[true, 100], [false, 0]]));

    // race and wheel
    const race = await G.createMatch(who(teacher), compId, { type: "RACE", teamIds: [red!.id, blue!.id], questions: 4, finish: 4, categoryIds: [], timer: 0 });
    if (!race.ok) throw new Error("race");
    expect(await G.finishMatch(who(teacher), race.id, { race: { finish: 4, distance: { [red!.id]: 4, [blue!.id]: 1 }, order: [red!.id], asked: 3 } })).toMatchObject({ ok: true });
    expect(await G.createMatch(who(teacher), compId, { type: "WHEEL", source: "TEAMS", custom: [], removeChosen: true })).toMatchObject({ ok: true });
    expect(await G.createMatch(who(teacher), compId, { type: "WHEEL", source: "CUSTOM", custom: ["one"], removeChosen: false })).toMatchObject({ ok: false, code: "invalid" });
    expect(await G.saveTeams(who(teacher), compId, [{ name: "X", color: "#000000", startScore: 0, studentIds: [] }, { name: "Y", color: "#000000", startScore: 0, studentIds: [] }])).toMatchObject({ ok: false, code: "locked" });

    // totals: red 10 + (Jeopardy total) + 0 + 100 ; blue 0 + 100 + 100 + 70 -> red wins
    expect(await G.finishCompetition(who(other), compId)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await G.finishCompetition(who(teacher), compId)).toMatchObject({ ok: true });
    const final = await db.gameTeam.findMany({ where: { competitionId: compId }, orderBy: { finalRank: "asc" } });
    expect(final.map((t) => [t.name, t.finalScore, t.finalRank, t.isWinner])).toEqual([["Red", 10 + total + 0 + 100, 1, true], ["Blue", 100 + 100 + 70, 2, false]]);
  });
  it("students see only the finished result and the ranking counts their wins; prizes go to a team or a student", async () => {
    const teams = await db.gameTeam.findMany({ where: { competitionId: compId }, orderBy: { order: "asc" } });
    expect(await G.awardPrize(who(teacher), compId, "Book", { teamId: teams[0]!.id })).toMatchObject({ ok: true });
    expect(await G.awardPrize(who(teacher), compId, "Pen", { studentId: s[3].id })).toMatchObject({ ok: true });
    expect(await G.awardPrize(who(teacher), compId, "Pen", { studentId: s[5].id })).toMatchObject({ ok: false, code: "notFound" }); // not in this competition
    expect(await G.awardPrize(who(teacher), compId, "Pen", { teamId: teams[0]!.id, studentId: s[0].id })).toMatchObject({ ok: false, code: "invalid" });
    const list = await G.finishedCompetitions(who(student));
    expect(list).toHaveLength(1);
    const view = await G.competitionResult(who(s[0]), compId);
    expect(JSON.stringify(view)).not.toMatch(/answer|"text"|A1/); // no questions or answers
    expect(view!.teams[0]!.isWinner).toBe(true);
    const rank = await G.studentRanking(who(student));
    expect(rank.find((r) => r.id === s[0].id)).toMatchObject({ played: 1, won: 1 });
    expect(rank.find((r) => r.id === s[2].id)).toMatchObject({ played: 1, won: 0 });
    expect(rank.find((r) => r.id === s[3].id)).toMatchObject({ prizes: 1 });
    expect(rank[0]!.won).toBe(1);
  });
  it("an unfinished competition is invisible to students", async () => {
    const c = await G.createCompetition(who(admin), { title: "Draft", date: day, description: "", level: "BEGINNER" });
    if (!c.ok) throw new Error("c");
    expect(await G.competitionResult(who(student), c.id)).toBeNull();
    expect((await G.finishedCompetitions(who(student))).some((x) => x.id === c.id)).toBe(false);
    expect(await G.deleteCompetition(who(teacher), c.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await G.deleteCompetition(who(admin), c.id)).toMatchObject({ ok: true });
  });
});
