import { execSync } from "node:child_process";
import { randomUUID as id } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestSchema } from "../test/test-db";
import type { CompetitionOp, SyncOp } from "./game-sync-schema";
import { syncRequestSchema } from "./game-sync-schema";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const testDb = createTestSchema("gamesync");
process.env.DATABASE_URL = testDb.url;

type Db = typeof import("./db")["db"];
let db: Db, S: typeof import("./game-sync-db");
let n = 0; const phone = () => `+99890992${String(++n).padStart(4, "0")}`;
const mk = (role: string, name: string) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phone(), passwordHash: "x" } });
let admin: any, teacher: any, other: any, student: any, mine: any[] = [], theirs: any[] = [];
const who = (u: { id: string; role: string }) => ({ id: u.id, role: u.role });

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; S = await import("./game-sync-db");
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher"); other = await mk("TEACHER", "Other"); student = await mk("STUDENT", "Stu");
  for (let i = 0; i < 4; i++) mine.push(await mk("STUDENT", `Mine ${i}`));
  for (let i = 0; i < 2; i++) theirs.push(await mk("STUDENT", `Theirs ${i}`));
  const g = await db.group.create({ data: { name: "G1", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  const g2 = await db.group.create({ data: { name: "G2", teacherId: other.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  for (const p of mine) await db.enrollment.create({ data: { studentId: p.id, groupId: g.id } });
  for (const p of theirs) await db.enrollment.create({ data: { studentId: p.id, groupId: g2.id } });
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); });

function bundle(over: Partial<CompetitionOp> = {}, ids = mine): CompetitionOp {
  const a = id(), b = id();
  return {
    type: "competition", clientId: id(), title: "Offline Sunday", date: "2027-05-09", description: "", level: "BEGINNER", status: "FINISHED",
    teams: [{ clientId: a, name: "Red", color: "#ff0000", startScore: 0, sourceGroupId: null, studentIds: ids.slice(0, 2).map((x) => x.id) }, { clientId: b, name: "Blue", color: "#0000ff", startScore: 0, sourceGroupId: null, studentIds: ids.slice(2, 4).map((x) => x.id) }],
    matches: [{ clientId: id(), type: "JEOPARDY", status: "FINISHED", order: 0, config: { type: "JEOPARDY", categoryIds: ["x", "y"], rows: 1, bonus: false, penalty: false, timer: 0 }, state: { scores: { [a]: 500, [b]: 200 } } }],
    awards: [{ clientId: id(), prizeName: "Book", teamClientId: a }],
    ...over,
  } as CompetitionOp;
}
const sync = (u: any, ...ops: SyncOp[]) => S.syncOps(who(u), ops);

describe("the request is validated", () => {
  it("rejects bad shapes", () => {
    expect(syncRequestSchema.safeParse({ ops: [] }).success).toBe(false);
    expect(syncRequestSchema.safeParse({ ops: [{ type: "competition", clientId: "not-a-uuid" }] }).success).toBe(false);
    const ok = syncRequestSchema.safeParse({ ops: [bundle()] }); expect(ok.success, JSON.stringify(ok.error?.issues)).toBe(true);
  });
});

describe("competition sync", () => {
  it("saves a finished competition; the server works out the winner and the places itself", async () => {
    const op = bundle(); (op.teams[0] as Record<string, unknown>).isWinner = true; // a client claim, ignored
    const [r] = await sync(teacher, op);
    expect(r).toMatchObject({ status: "ok" });
    const c = await db.gameCompetition.findUnique({ where: { id: op.clientId }, include: { teams: { orderBy: { order: "asc" }, include: { members: true } }, matches: { include: { results: true } }, awards: true } });
    expect(c).toMatchObject({ clientId: op.clientId, status: "FINISHED", createdById: teacher.id });
    expect(c!.teams.map((t) => [t.name, t.finalRank, t.finalScore, t.isWinner])).toEqual([["Red", 1, 500, true], ["Blue", 2, 200, false]]);
    expect(c!.teams[0]!.members).toHaveLength(2);
    expect(c!.matches[0]!.results).toHaveLength(2);
    expect(c!.awards[0]).toMatchObject({ prizeName: "Book", teamId: c!.teams[0]!.id });
  });
  it("the same bundle sent twice (or many times) makes no second competition", async () => {
    const op = bundle();
    expect((await sync(teacher, op))[0]!.status).toBe("ok");
    expect((await sync(teacher, op))[0]!.status).toBe("duplicate");
    expect((await sync(teacher, op, op))).toHaveLength(2);
    expect(await db.gameCompetition.count({ where: { clientId: op.clientId } })).toBe(1);
    expect(await db.gameTeam.count({ where: { competitionId: op.clientId } })).toBe(2);
    expect(await db.gameMatch.count({ where: { competitionId: op.clientId } })).toBe(1);
    expect(await db.gamePrizeAward.count({ where: { competitionId: op.clientId } })).toBe(1);
  });
  it("an unfinished version, then the finished one: one competition, updated", async () => {
    const op = bundle({ status: "ACTIVE", matches: [], awards: [] });
    expect((await sync(teacher, op))[0]!.status).toBe("ok");
    expect((await db.gameCompetition.findUnique({ where: { id: op.clientId } }))!.status).toBe("ACTIVE");
    const done = bundle({ clientId: op.clientId });
    done.teams = op.teams; done.matches = [{ ...done.matches[0]!, state: { scores: { [op.teams[0]!.clientId]: 100, [op.teams[1]!.clientId]: 400 } } }]; done.awards = [];
    expect((await sync(teacher, done))[0]!.status).toBe("ok");
    expect(await db.gameCompetition.count({ where: { clientId: op.clientId } })).toBe(1);
    const t = await db.gameTeam.findMany({ where: { competitionId: op.clientId }, orderBy: { finalRank: "asc" } });
    expect(t.map((x) => x.name)).toEqual(["Blue", "Red"]);
    expect(t).toHaveLength(2);
  });
  it("a teacher cannot send another teacher's students; nothing is saved", async () => {
    const op = bundle({}, theirs.concat(mine.slice(0, 2)));
    expect(await sync(teacher, op)).toEqual([{ clientId: op.clientId, status: "rejected", code: "notTeacherStudent" }]);
    expect(await db.gameCompetition.count({ where: { clientId: op.clientId } })).toBe(0);
  });
  it("one student in two teams, a prize for an unknown team, and a student are refused", async () => {
    const dup = bundle(); dup.teams[1]!.studentIds = [dup.teams[0]!.studentIds[0]!, ...dup.teams[1]!.studentIds.slice(1)];
    expect((await sync(admin, dup))[0]!.status).toBe("rejected");
    const badAward = bundle(); badAward.awards = [{ clientId: id(), prizeName: "x", teamClientId: id() }];
    expect((await sync(admin, badAward))[0]!.status).toBe("rejected");
    expect((await sync(student, bundle()))[0]).toMatchObject({ status: "rejected", code: "forbidden" });
  });
  it("another teacher cannot overwrite a competition that is not theirs", async () => {
    const op = bundle({ status: "ACTIVE", matches: [], awards: [] });
    await sync(teacher, op);
    expect((await sync(other, { ...op, title: "stolen" }))[0]).toMatchObject({ status: "rejected", code: "forbidden" });
    expect((await db.gameCompetition.findUnique({ where: { id: op.clientId } }))!.title).toBe("Offline Sunday");
  });
});

describe("questions and prizes sync", () => {
  const item = (text: string, category = "Offline Cat") => ({ clientId: id(), category, level: "BEGINNER" as const, text, answer: "a", options: [], difficulty: 1, points: 100 });
  it("creates the category and the questions once; again = duplicate; the same text under another id is skipped", async () => {
    const a = item("Unique offline question one"), b = item("Unique offline question two");
    const op: SyncOp = { type: "questions", clientId: id(), items: [a, b] };
    expect(await sync(teacher, op)).toEqual([{ clientId: op.clientId, status: "ok", created: 2 }]);
    expect((await sync(teacher, op))[0]).toMatchObject({ status: "duplicate", created: 0 });
    const same: SyncOp = { type: "questions", clientId: id(), items: [{ ...a, clientId: id() }] };
    expect((await sync(admin, same))[0]).toMatchObject({ status: "duplicate" });
    expect(await db.gameQuestion.count({ where: { text: a.text } })).toBe(1);
    expect(await db.gameCategory.count({ where: { name: "Offline Cat" } })).toBe(1);
  });
  it("prizes are added once", async () => {
    const op: SyncOp = { type: "prizes", clientId: id(), names: ["Sync prize", "Sync prize"] };
    expect((await sync(admin, op))[0]).toMatchObject({ status: "ok", created: 1 });
    expect((await sync(admin, { ...op, clientId: id() }))[0]!.status).toBe("duplicate");
    expect(await db.gamePrize.count({ where: { name: "Sync prize" } })).toBe(1);
  });
});

describe("snapshot", () => {
  it("a teacher gets only their own students and groups", async () => {
    const s = await S.snapshotFor(who(teacher));
    expect(s.students.map((x) => x.id).sort()).toEqual(mine.map((x) => x.id).sort());
    expect(s.groups.every((g) => g.studentIds.every((x) => mine.some((m) => m.id === x)))).toBe(true);
    expect(s.categories.length).toBeGreaterThan(0);
  });
});
