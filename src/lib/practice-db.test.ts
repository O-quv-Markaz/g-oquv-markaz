import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const file = path.join(os.tmpdir(), `practice-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db;
let P: typeof import("./practice-db");
let L: typeof import("./leaderboard");
let n = 0;
const at = (iso: string) => new Date(`${iso}+05:00`);
const NOW = at("2026-11-18T10:00:00");

async function student(name = "Stud") {
  n++;
  return db.user.create({ data: { role: "STUDENT", fullName: `${name} Test${n}`, phone: `+99890200${String(n).padStart(4, "0")}`, passwordHash: "x" } });
}
async function course(words: number) {
  const t = await db.user.create({ data: { role: "TEACHER", fullName: "T Eacher", phone: `+99890300${String(++n).padStart(4, "0")}`, passwordHash: "x" } });
  const c = await db.course.create({ data: { title: "C", level: "A1", status: "PUBLISHED", visibility: "ALL", createdById: t.id } });
  const u = await db.courseUnit.create({ data: { courseId: c.id, title: "U" } });
  const l = await db.lesson.create({ data: { unitId: u.id, title: "L", status: "PUBLISHED" } });
  for (let i = 0; i < words; i++) await db.vocabularyItem.create({ data: { lessonId: l.id, order: i, word: `wordnumber${i}`, translationUz: `tarjima ${i}`, translationRu: `перевод ${i}` } });
  return { c, l, ids: (await db.vocabularyItem.findMany({ where: { lessonId: l.id }, orderBy: { order: "asc" } })).map((v) => v.id) };
}

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db;
  P = await import("./practice-db");
  L = await import("./leaderboard");
});
afterAll(async () => { await db.$disconnect(); for (const s of ["", "-journal"]) fs.rmSync(file + s, { force: true }); });

describe("flashcards", () => {
  it("reviews follow Leitner, reject not-due cards, and cap XP per day", async () => {
    const s = await student();
    const { ids } = await course(45);
    const start = await P.startFlashcards(s, "en", "new", NOW);
    expect(start.ok && start.cards.length).toBe(20);
    const r1 = await P.reviewCard(s, ids[0]!, "good", "en", NOW);
    expect(r1).toMatchObject({ ok: true, box: 2, xp: 1 });
    expect(r1.ok && r1.dueAt).toBe("2026-11-19T19:00:00.000Z"); // 18 Nov + 2 days = 20 Nov 00:00 Tashkent
    expect(await P.reviewCard(s, ids[0]!, "good", "en", NOW)).toMatchObject({ ok: false, code: "notDue" });
    // two days later it is due again and moves on to box 3; "almost" keeps the box; "again" resets to 1
    const later = at("2026-11-21T09:00:00");
    expect(await P.reviewCard(s, ids[0]!, "almost", "en", later)).toMatchObject({ ok: true, box: 2, xp: 0 });
    const a = await P.reviewCard(s, ids[1]!, "good", "en", NOW);
    expect(a).toMatchObject({ ok: true, box: 2 });
    expect(await P.reviewCard(s, ids[1]!, "again", "en", later)).toMatchObject({ ok: true, box: 1 });
    // daily XP cap: 40
    let xp = 1 + 1; // already given for ids[0] and ids[1] today
    for (let i = 2; i < 45; i++) { const r = await P.reviewCard(s, ids[i]!, "good", "en", NOW); if (r.ok) xp += r.xp; else break; }
    expect(xp).toBe(40);
  });
  it("a student cannot review a word they cannot see", async () => {
    const s = await student();
    expect(await P.reviewCard(s, "does-not-exist", "good", "en", NOW)).toMatchObject({ ok: false, code: "notFound" });
  });
});

describe("drills", () => {
  it("needs at least 4 words", async () => {
    const s = await student();
    await db.vocabularyItem.deleteMany({});
    const { } = await course(3);
    expect(await P.startDrill(s, "en", "translation")).toMatchObject({ ok: false, code: "notEnoughWords" });
  });
  it("answers are checked on the server, XP once, mistakes go to box 1", async () => {
    await db.vocabularyItem.deleteMany({});
    await course(8);
    const s = await student();
    const other = await student();
    const started = await P.startDrill(s, "en", "translation");
    if (!started.ok) throw new Error("start failed");
    expect(JSON.stringify(started.questions)).not.toMatch(/correctKey|accepted/);
    const stored = JSON.parse((await db.drillSession.findUniqueOrThrow({ where: { id: started.sessionId } })).questions) as { correctKey: string; itemId: string; options: { key: string }[] }[];
    // somebody else cannot answer my session
    expect(await P.answerDrill(other, started.sessionId, 0, stored[0]!.correctKey, NOW)).toMatchObject({ ok: false, code: "notFound" });
    // finishing early is refused
    expect(await P.finishDrill(s, started.sessionId, NOW)).toMatchObject({ ok: false, code: "incomplete" });
    // answer everything right except question 0
    const wrongKey = stored[0]!.options.find((o) => o.key !== stored[0]!.correctKey)!.key;
    const first = await P.answerDrill(s, started.sessionId, 0, wrongKey, NOW);
    expect(first).toMatchObject({ ok: true, correct: false });
    for (let i = 1; i < stored.length; i++) expect(await P.answerDrill(s, started.sessionId, i, stored[i]!.correctKey, NOW)).toMatchObject({ ok: true, correct: true });
    const card = await db.cardState.findUniqueOrThrow({ where: { userId_vocabularyItemId: { userId: s.id, vocabularyItemId: stored[0]!.itemId } } });
    expect(card.box).toBe(1);
    const done = await P.finishDrill(s, started.sessionId, NOW);
    expect(done).toMatchObject({ ok: true, qualifies: true, xp: 10 });
    const again = await P.finishDrill(s, started.sessionId, NOW);
    expect(again).toMatchObject({ ok: true, xp: 10 });
    expect((await db.xpEvent.findMany({ where: { userId: s.id, source: "DRILL" } })).length).toBe(1);
  });
  it("a poor session earns no XP", async () => {
    const s = await student();
    const started = await P.startDrill(s, "en", "english");
    if (!started.ok) throw new Error("start failed");
    for (let i = 0; i < started.questions.length; i++) await P.answerDrill(s, started.sessionId, i, "nope", NOW);
    expect(await P.finishDrill(s, started.sessionId, NOW)).toMatchObject({ ok: true, qualifies: false, xp: 0 });
  });
});

describe("leaderboard rules (database)", () => {
  it("only ACTIVE students of ACTIVE enrollments; opted-out hidden from others; staff see full names", async () => {
    const { awardLesson } = await import("./xp");
    const g = await db.group.create({ data: { name: "G1", startDate: at("2026-01-01T00:00:00"), status: "ACTIVE" } });
    const a = await student("Alice"), b = await student("Bob"), c = await student("Cara"), d = await student("Dina");
    for (const [s, st] of [[a, "ACTIVE"], [b, "ACTIVE"], [c, "LEFT"], [d, "ACTIVE"]] as const) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id, status: st } });
    await db.user.update({ where: { id: b.id }, data: { leaderboardVisible: false } });
    await db.user.update({ where: { id: d.id }, data: { status: "ARCHIVED" } });
    for (const [s, k] of [[a, "1"], [b, "2"], [c, "3"], [d, "4"]] as const) await awardLesson(s.id, `lb${k}`, NOW);
    L.clearLeaderboardCache();
    const q = { period: "week", scope: "group", groupId: g.id } as const;
    const asAlice = (await L.loadBoard({ id: a.id, role: "STUDENT" }, q, NOW))!;
    expect(asAlice.top.map((r) => r.userId)).toEqual([a.id]); // Bob hidden, Cara left, Dina archived
    expect(asAlice.top[0]!.name).toBe(`Alice T.`.replace("T.", `T.`));
    const asBob = (await L.loadBoard({ id: b.id, role: "STUDENT" }, q, NOW))!;
    expect(asBob.me).not.toBeNull();
    const asAdmin = (await L.loadBoard({ id: "adm", role: "ADMIN" }, q, NOW))!;
    expect(asAdmin.top.map((r) => r.userId).sort()).toEqual([a.id, b.id].sort());
    expect(asAdmin.top.find((r) => r.userId === a.id)!.name).toBe(a.fullName);
    // a student cannot read another group's board; a teacher only their own
    const other = await db.group.create({ data: { name: "G2", startDate: at("2026-01-01T00:00:00"), status: "ACTIVE" } });
    const sneaky = (await L.loadBoard({ id: a.id, role: "STUDENT" }, { ...q, groupId: other.id }, NOW))!;
    expect(sneaky.groupId).toBe(g.id); // falls back to a group they belong to, never the requested foreign one
    const teacher = { id: "not-the-owner", role: "TEACHER" } as const;
    expect((await L.loadBoard(teacher, { period: "week", scope: "center" }, NOW))!.groups).toEqual([]);
  });
});
