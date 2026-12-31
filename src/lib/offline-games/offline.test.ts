import { describe, expect, it } from "vitest";
import { SAMPLE_CSV } from "../game-import";
import type { SyncOp, SyncResult } from "../game-sync-schema";
import * as d from "./data";
import { backoffMs, dueEntries, enqueue, pendingCount, rejectedEntries, retryRejected, runSync, type SyncDeps } from "./queue";
import { memoryStore, uuid, type Store } from "./store";

const snapshot = (): d.Snapshot => ({
  at: "2027-01-01T00:00:00Z", categories: [{ id: "c1", name: "Grammar" }, { id: "c2", name: "Words" }],
  questions: ["c1", "c2"].flatMap((c, ci) => [100, 200, 300].map((p, i) => ({ id: `q${ci}${i}`, categoryId: c, level: "BEGINNER", difficulty: 1, points: p, text: `Question ${c} ${p}`, answer: "yes", options: [] }))),
  groups: [{ id: "g1", name: "Group A", level: "BEGINNER", studentIds: ["s1", "s2"] }, { id: "g2", name: "Group B", level: "BEGINNER", studentIds: ["s3", "s4"] }],
  students: ["s1", "s2", "s3", "s4"].map((id, i) => ({ id, name: `Pupil ${i + 1}`, groupId: i < 2 ? "g1" : "g2", group: i < 2 ? "Group A" : "Group B" })), prizes: ["Book"],
});
async function fresh(): Promise<Store> { const s = memoryStore(); await d.saveSnapshot(s, snapshot()); return s; }
const comp = async (s: Store) => { const c = await d.createCompetition(s, { title: "Sunday", date: "2027-05-09", description: "", level: "BEGINNER" }); if (!("id" in c)) throw new Error("x"); return c; };
const teams = (a = "s1", b = "s3") => [{ name: "Red", color: "#f00", startScore: 0, sourceGroupId: null, studentIds: [a, "s2"] }, { name: "Blue", color: "#00f", startScore: 0, sourceGroupId: null, studentIds: [b, "s4"] }];

describe("offline CSV import", () => {
  it("checks without saving, then saves the good rows, skips bad and duplicate rows, and queues them once", async () => {
    const s = await fresh();
    const csv = `category,level,question,answer,options,difficulty\nTenses,BEGINNER,Past of go?,went,,1\nTenses,BEGINNER,Past of go?,went,,1\nTenses,BEGINNER,,empty,,1\nTenses,BEGINNER,Question c1 100,yes,,1\n`;
    const check = await d.importLocal(s, csv, false);
    expect(check).toMatchObject({ ok: true, committed: false, valid: 1 });
    expect(await pendingCount(s)).toBe(0);
    const r = await d.importLocal(s, csv, true);
    expect(r).toMatchObject({ ok: true, committed: true, created: 1 });
    expect(r.ok && r.errors.length).toBe(1);
    expect((await d.getBank(s)).questions.length).toBe(7);
    expect((await d.getBank(s)).categories.map((c) => c.name)).toContain("Tenses");
    expect(await pendingCount(s)).toBe(1);
    expect(await d.importLocal(s, csv, true)).toMatchObject({ committed: false, created: 0 }); // the same file again adds nothing
    expect(await pendingCount(s)).toBe(1);
  });
  it("the sample file works and a file without the header is refused", async () => {
    const s = await fresh();
    expect(await d.importLocal(s, SAMPLE_CSV, true)).toMatchObject({ ok: true, committed: true });
    expect(await d.importLocal(s, "a,b\n1,2", false)).toMatchObject({ ok: false, code: "missingHeader" });
  });
});

describe("offline game", () => {
  it("makes teams, plays Jeopardy, finishes, awards and keeps one queue entry per competition (survives a 'refresh')", async () => {
    const s = await fresh();
    const c = await comp(s);
    expect(await d.saveTeams(s, c.id, teams())).toEqual({ ok: true });
    const cc = (await d.getCompetition(s, c.id))!;
    const [red, blue] = cc.teams;
    const m = await d.createMatch(s, c.id, { type: "JEOPARDY", categoryIds: ["c1", "c2"], rows: 3, bonus: false, penalty: false, timer: 0 });
    if (!m.ok) throw new Error(m.code);
    const play = (await d.getPlayData(s, m.id))!;
    expect(play.teams).toHaveLength(2);
    expect(Object.keys(play.questions).length).toBe(6);
    await d.saveMatchState(s, m.id, { ...play.state, scores: { [red!.id]: 300, [blue!.id]: 100 } });
    expect(await d.finishMatch(s, m.id, { ...play.state, scores: { [red!.id]: 300, [blue!.id]: 100 } })).toEqual({ ok: true });
    expect(await d.finishMatch(s, m.id, play.state)).toMatchObject({ ok: false, code: "locked" });
    expect(await d.awardPrize(s, c.id, "Book", { teamId: red!.id })).toEqual({ ok: true });
    expect(await d.finishCompetition(s, c.id)).toEqual({ ok: true });
    const done = (await d.getCompetition(s, c.id))!;
    expect(done.status).toBe("FINISHED");
    expect(done.teams.find((t) => t.name === "Red")).toMatchObject({ finalRank: 1, finalScore: 300, isWinner: true });
    expect(await pendingCount(s)).toBe(1); // coalesced: only the newest version of the competition
    const op = (await dueEntries(s, Date.now(), true))[0]!.op;
    expect(op).toMatchObject({ type: "competition", clientId: c.id, status: "FINISHED" });
    expect(op.type === "competition" && op.matches[0]!.status).toBe("FINISHED");
    expect(await d.saveTeams(s, c.id, teams())).toMatchObject({ ok: false, code: "locked" });
  });
  it("tug of war, race and wheel can be made offline", async () => {
    const s = await fresh();
    const c = await comp(s); await d.saveTeams(s, c.id, teams());
    const [a, b] = (await d.getCompetition(s, c.id))!.teams;
    expect(await d.createMatch(s, c.id, { type: "TUG", teamIds: [a!.id, b!.id], questions: 4, steps: 3, categoryIds: [], timer: 0 })).toMatchObject({ ok: true });
    expect(await d.createMatch(s, c.id, { type: "RACE", teamIds: [a!.id, b!.id], questions: 4, finish: 5, categoryIds: [], timer: 0 })).toMatchObject({ ok: true });
    expect(await d.createMatch(s, c.id, { type: "WHEEL", source: "TEAMS", custom: [], removeChosen: false })).toMatchObject({ ok: true });
    expect(await d.createMatch(s, c.id, { type: "WHEEL", source: "PRIZES", custom: [], removeChosen: false })).toMatchObject({ ok: false }); // one prize is not a wheel
    expect((await d.listMatches(s, c.id)).map((m) => m.type)).toEqual(["TUG", "RACE", "WHEEL"]);
  });
  it("refuses a student that is not in the downloaded list and one student in two teams", async () => {
    const s = await fresh(); const c = await comp(s);
    expect(await d.saveTeams(s, c.id, teams("nobody"))).toMatchObject({ ok: false, code: "notTeacherStudent" });
    expect((await d.saveTeams(s, c.id, [teams()[0]!, { ...teams()[1]!, studentIds: ["s1", "s4"] }])).ok).toBe(false);
  });
});

const results = (ops: SyncOp[], status: SyncResult["status"] = "ok", code?: string): SyncResult[] => ops.map((o) => ({ clientId: o.clientId, status, code }));
const dep = (f: (ops: SyncOp[]) => Promise<{ status: number; results?: SyncResult[] }>): SyncDeps => ({ post: f });

describe("sync queue", () => {
  const op = (id = uuid()): SyncOp => ({ type: "prizes", clientId: id, names: ["x"] });
  it("a network error keeps everything and waits longer each time", async () => {
    const s = memoryStore(); await enqueue(s, "a", op(), 1000);
    const bad = dep(async () => { throw new Error("offline"); });
    expect(await runSync(s, bad, false)).toMatchObject({ failed: true });
    expect(await pendingCount(s)).toBe(1);
    expect(await dueEntries(s, Date.now())).toHaveLength(0); // paused
    expect(await dueEntries(s, Date.now(), true)).toHaveLength(1); // "send now" ignores the pause
    expect(backoffMs(1)).toBeLessThan(backoffMs(2)); expect(backoffMs(99)).toBe(10 * 60_000);
  });
  it("a server error (5xx) keeps the queue; login needed keeps it too and says so", async () => {
    const s = memoryStore(); await enqueue(s, "a", op());
    expect(await runSync(s, dep(async () => ({ status: 503 })), true)).toMatchObject({ failed: true });
    expect(await runSync(s, dep(async () => ({ status: 401 })), true)).toMatchObject({ needLogin: true });
    expect(await pendingCount(s)).toBe(1);
  });
  it("ok and duplicate remove the entry; rejected keeps it (marked) and can be retried", async () => {
    const s = memoryStore(); const a = op(), b = op(), c = op();
    await enqueue(s, "a", a); await enqueue(s, "b", b); await enqueue(s, "c", c);
    const out = await runSync(s, dep(async (ops) => ({ status: 200, results: [{ clientId: a.clientId, status: "ok" }, { clientId: b.clientId, status: "duplicate" }, { clientId: c.clientId, status: "rejected", code: "notTeacherStudent" }] })), true);
    expect(out).toMatchObject({ done: 2, rejected: 1 });
    expect(await pendingCount(s)).toBe(0);
    expect((await rejectedEntries(s)).map((e) => e.code)).toEqual(["notTeacherStudent"]);
    expect(await retryRejected(s)).toBe(1);
    expect(await pendingCount(s)).toBe(1);
  });
  it("an entry changed while it was being sent stays queued (the newer version is not lost)", async () => {
    const s = memoryStore(); const a = op();
    await enqueue(s, "a", a);
    const out = await runSync(s, dep(async (ops) => { await enqueue(s, "a", { type: "prizes", clientId: a.clientId, names: ["newer"] }); return { status: 200, results: results(ops) }; }), true);
    expect(out.done).toBe(0);
    expect(await pendingCount(s)).toBe(1);
  });
  it("sending the same queue twice in a row sends nothing the second time", async () => {
    const s = memoryStore(); await enqueue(s, "a", op());
    let calls = 0;
    const ok = dep(async (ops) => { calls++; return { status: 200, results: results(ops) }; });
    await runSync(s, ok, true); await runSync(s, ok, true);
    expect(calls).toBe(1);
  });
  it("the same key replaces the old entry (one entry per competition)", async () => {
    const s = memoryStore(); await enqueue(s, "competition:1", op()); await enqueue(s, "competition:1", op());
    expect(await pendingCount(s)).toBe(1);
  });
});
