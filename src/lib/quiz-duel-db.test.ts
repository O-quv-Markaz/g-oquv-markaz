import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const file = path.join(os.tmpdir(), `qd-test-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
type Db = typeof import("./db")["db"];
let db: Db, Q: typeof import("./quiz-db"), D: typeof import("./duel-db");
let n = 0;
const T0 = new Date("2026-11-22T10:00:00Z");
const at = (sec: number, base = T0) => new Date(base.getTime() + sec * 1000);
const mk = (role: string, name: string, extra: Record<string, unknown> = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99890500${String(++n).padStart(4, "0")}`, passwordHash: "x", onboardingCompletedAt: new Date(), ...extra } });
const actor = (u: { id: string; role: string }) => ({ id: u.id, role: u.role as "STUDENT" | "TEACHER" | "ADMIN" });
let t1: any, t2: any, g1: any, g2: any, s1: any, s2: any, quizId = "";
const qid = (i: number) => `qq${i}`;

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; Q = await import("./quiz-db"); D = await import("./duel-db");
  t1 = await mk("TEACHER", "Teacher One"); t2 = await mk("TEACHER", "Teacher Two");
  g1 = await db.group.create({ data: { name: "G1", teacherId: t1.id, startDate: T0 } }); g2 = await db.group.create({ data: { name: "G2", teacherId: t2.id, startDate: T0 } });
  s1 = await mk("STUDENT", "Anna Student"); s2 = await mk("STUDENT", "Boris Other");
  await db.enrollment.create({ data: { studentId: s1.id, groupId: g1.id } }); await db.enrollment.create({ data: { studentId: s2.id, groupId: g2.id } });
});
afterAll(async () => { await db.$disconnect(); for (const s of ["", "-journal"]) fs.rmSync(file + s, { force: true }); });

const questions = () => [
  { id: qid(1), type: "SINGLE", prompt: "Pick b", options: ["a", "b", "c"], correct: 1, acceptedAnswers: [], explanation: "EXPL-1", points: 2, audioMaterialId: null, shareInChallenges: true },
  { id: qid(2), type: "MULTIPLE", prompt: "Pick a and c", options: ["a", "b", "c"], correct: [0, 2], acceptedAnswers: [], explanation: "EXPL-2", points: 1, audioMaterialId: null, shareInChallenges: false },
  { id: qid(3), type: "TRUE_FALSE", prompt: "Sky is blue", options: ["True", "False"], correct: 0, acceptedAnswers: [], explanation: "EXPL-3", points: 1, audioMaterialId: null, shareInChallenges: true },
  { id: qid(4), type: "FILL_BLANK", prompt: "I ___ happy", options: [], correct: null, acceptedAnswers: ["am", "'m"], explanation: "EXPL-4", points: 1, audioMaterialId: null, shareInChallenges: false },
];
const settings = (over: Record<string, unknown> = {}) => ({ id: quizId, title: "Quiz A", description: "", level: "A1", skill: "GRAMMAR", language: "EN", timeLimitMinutes: 10, passMarkPercent: 60, attemptsAllowed: 1, shuffleQuestions: true, shuffleOptions: true, showAnswers: "AFTER_SUBMIT", opensAt: null, closesAt: null, lessonId: null, questions: questions(), ...over });

describe("teacher quizzes", () => {
  it("builds, validates before publishing, and only the author edits", async () => {
    const c = await Q.createQuiz(actor(t1), "Quiz A"); if (!c.ok) throw new Error("create"); quizId = c.id;
    const bad = questions(); bad[0]!.correct = null;
    const saved = await Q.saveQuiz(actor(t1), settings({ questions: bad }));
    expect(saved.ok && Object.keys(saved.issues)).toEqual([qid(1)]);
    expect(await Q.setQuizStatus(actor(t1), quizId, "PUBLISHED", T0)).toMatchObject({ ok: false, code: "incomplete" });
    expect(await Q.saveQuiz(actor(t2), settings())).toMatchObject({ ok: false, code: "notFound" }); // another teacher cannot edit it
    expect(await Q.saveQuiz(actor(t1), settings())).toMatchObject({ ok: true, issues: {} });
    expect(await Q.setQuizStatus(actor(t1), quizId, "PUBLISHED", T0)).toEqual({ ok: true });
  });
  it("assign: teacher only to OWN groups; students of those groups are notified", async () => {
    expect(await Q.assignQuiz(actor(t1), quizId, [g2.id], null, null)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await Q.assignQuiz(actor(t1), quizId, [g1.id], null, null)).toEqual({ ok: true });
    expect(await db.notification.count({ where: { userId: s1.id, type: "QUIZ_ASSIGNED" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: s2.id, type: "QUIZ_ASSIGNED" } })).toBe(0);
  });
  it("a student of another group cannot see, open or take it", async () => {
    expect(await Q.studentQuizzes(actor(s2), T0)).toEqual([]);
    expect(await Q.startAttempt(actor(s2), quizId, T0)).toMatchObject({ ok: false, code: "notFound" });
    expect((await Q.studentQuizzes(actor(s1), T0))!.map((q) => q.id)).toEqual([quizId]);
  });
});

describe("taking a quiz", () => {
  let attempt = "";
  it("starts with stored random orders and a server deadline; the student view leaks nothing", async () => {
    const r = await Q.startAttempt(actor(s1), quizId, T0); if (!r.ok) throw new Error("start"); attempt = r.attemptId;
    const row = await db.quizAttempt.findUniqueOrThrow({ where: { id: attempt } });
    expect(row.deadlineAt!.getTime() - T0.getTime()).toBe(600_000);
    expect(JSON.parse(row.questionOrder)).toHaveLength(4);
    expect(Object.keys(JSON.parse(row.optionOrders))).toHaveLength(4);
    const v = await Q.attemptView(actor(s1), attempt, at(5));
    expect(v!.state).toBe("taking");
    expect(JSON.stringify(v)).not.toMatch(/EXPL|correct|acceptedAnswers|explanation/);
    expect((await Q.startAttempt(actor(s1), quizId, at(6)) as { attemptId: string }).attemptId).toBe(attempt); // resume, not a second attempt
    expect(await Q.attemptView(actor(s2), attempt, at(5))).toBeNull(); // somebody else's attempt
  });
  it("autosaves, scores on the server, awards XP once, and shows the review per showAnswers", async () => {
    const row = await db.quizAttempt.findUniqueOrThrow({ where: { id: attempt } });
    const orders = JSON.parse(row.optionOrders) as Record<string, number[]>;
    const pos = (id: string, orig: number) => orders[id]!.indexOf(orig);
    expect(await Q.saveAnswer(actor(s1), attempt, qid(1), pos(qid(1), 1), at(10))).toEqual({ ok: true });
    expect(await Q.saveAnswer(actor(s1), attempt, qid(1), 99, at(11))).toMatchObject({ ok: false, code: "invalid" });
    expect(await Q.saveAnswer(actor(s2), attempt, qid(1), 0, at(11))).toMatchObject({ ok: false });
    const r = await Q.submitAttempt(actor(s1), attempt, { [qid(2)]: [pos(qid(2), 0), pos(qid(2), 2)], [qid(3)]: 0, [qid(4)]: "AM" }, at(60));
    expect(r).toMatchObject({ ok: true, expired: false, xp: 10 + 20 });
    const v = await Q.attemptView(actor(s1), attempt, at(61));
    expect(v).toMatchObject({ state: "done", score: 5, maxScore: 5, percent: 100, passed: true, reveal: true });
    expect(JSON.stringify((v as any).review)).toContain("EXPL-1");
    expect(await db.xpEvent.count({ where: { userId: s1.id, source: "QUIZ" } })).toBe(1);
    expect(await Q.saveAnswer(actor(s1), attempt, qid(1), 0, at(62))).toMatchObject({ ok: false, code: "done" });
  });
  it("showAnswers NEVER hides the review; AFTER_CLOSE hides it until the quiz closes", async () => {
    await db.quiz.update({ where: { id: quizId }, data: { showAnswers: "NEVER" } });
    expect((await Q.attemptView(actor(s1), attempt, at(70)) as any).review).toBeNull();
    await db.quiz.update({ where: { id: quizId }, data: { showAnswers: "AFTER_CLOSE", closesAt: new Date(T0.getTime() + 3600_000) } });
    expect((await Q.attemptView(actor(s1), attempt, at(70)) as any).review).toBeNull();
    expect((await Q.attemptView(actor(s1), attempt, at(3700)) as any).review).not.toBeNull();
    await db.quiz.update({ where: { id: quizId }, data: { showAnswers: "AFTER_SUBMIT", closesAt: null } });
  });
  it("attempt limit is enforced; an extra attempt only by the group's teacher (audited); XP only for the first attempt", async () => {
    expect(await Q.startAttempt(actor(s1), quizId, at(100))).toMatchObject({ ok: false, code: "noAttemptsLeft" });
    expect(await Q.grantExtraAttempt(actor(t2), quizId, s1.id)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await Q.grantExtraAttempt(actor(t1), quizId, s1.id)).toEqual({ ok: true });
    expect(await db.auditLog.count({ where: { action: "quiz.grantAttempt" } })).toBe(1);
    const r = await Q.startAttempt(actor(s1), quizId, at(200)); if (!r.ok) throw new Error("second");
    expect((await db.quizAttempt.findUniqueOrThrow({ where: { id: r.attemptId } })).attemptNo).toBe(2);
    // second attempt: save one answer, then let the clock run past the deadline
    await Q.saveAnswer(actor(s1), r.attemptId, qid(3), 0, at(210));
    const late = at(200 + 700); // 10 min limit + 100 s
    expect(await Q.saveAnswer(actor(s1), r.attemptId, qid(4), "am", late)).toMatchObject({ ok: false, code: "late" });
    const done = await db.quizAttempt.findUniqueOrThrow({ where: { id: r.attemptId } });
    expect(done.status).toBe("EXPIRED"); expect(done.score).toBe(1); // auto-submitted with what was saved
    expect(done.xpAwarded).toBe(0);
    expect(await db.xpEvent.count({ where: { userId: s1.id, source: "QUIZ" } })).toBe(1);
  });
  it("a late submit ignores the late payload; abandoned attempts expire lazily", async () => {
    await Q.grantExtraAttempt(actor(t1), quizId, s1.id);
    const r = await Q.startAttempt(actor(s1), quizId, at(2000)); if (!r.ok) throw new Error("third");
    const out = await Q.submitAttempt(actor(s1), r.attemptId, { [qid(3)]: 0 }, at(2000 + 900));
    expect(out).toMatchObject({ ok: true, expired: true });
    expect((await db.quizAttempt.findUniqueOrThrow({ where: { id: r.attemptId } })).score).toBe(0);
    await Q.grantExtraAttempt(actor(t1), quizId, s1.id);
    const r2 = await Q.startAttempt(actor(s1), quizId, at(5000)); if (!r2.ok) throw new Error("fourth");
    await Q.studentQuizzes(actor(s1), at(5000 + 3600));
    expect((await db.quizAttempt.findUniqueOrThrow({ where: { id: r2.attemptId } })).status).toBe("EXPIRED");
  });
  it("closed windows reject new attempts; teachers see results only for their own groups", async () => {
    await db.quiz.update({ where: { id: quizId }, data: { closesAt: new Date(T0.getTime() + 1000) } });
    await Q.grantExtraAttempt(actor(t1), quizId, s1.id);
    expect(await Q.startAttempt(actor(s1), quizId, at(9000))).toMatchObject({ ok: false, code: "closed" });
    await db.quiz.update({ where: { id: quizId }, data: { closesAt: null } });
    const res = await Q.quizResults(actor(t1), quizId);
    expect(res!.attempts.length).toBeGreaterThanOrEqual(3);
    expect(res!.accuracy[0]!.percent).toBeLessThanOrEqual(res!.accuracy[res!.accuracy.length - 1]!.percent!); // hardest first
    expect(await Q.quizResults(actor(t2), quizId)).toBeNull();
    expect((await Q.quizResults({ id: "adm", role: "ADMIN" }, quizId))!.attempts.length).toBe(res!.attempts.length);
    const first = res!.attempts[res!.attempts.length - 1]!;
    expect(await Q.attemptDetail(actor(t2), first.id)).toBeNull();
    expect((await Q.attemptDetail(actor(t1), first.id))!.rows.length).toBe(4);
  });
});

// ======================================================================= duels
let opp: any, third: any, hidden: any, outsider: any;
async function course() {
  const c = await db.course.create({ data: { title: "C", level: "A1", status: "PUBLISHED", visibility: "ALL", createdById: t1.id } });
  const u = await db.courseUnit.create({ data: { courseId: c.id, title: "U" } });
  const l = await db.lesson.create({ data: { unitId: u.id, title: "L", status: "PUBLISHED" } });
  for (let i = 0; i < 12; i++) await db.vocabularyItem.create({ data: { lessonId: l.id, order: i, word: `duelword${i}`, translationUz: `tarjima ${i}`, translationRu: `перевод ${i}` } });
}
const correctKeys = async (id: string) => (JSON.parse((await db.challenge.findUniqueOrThrow({ where: { id } })).questionSet).questions as { correctKey: string; options: { key: string }[] }[]);
async function playAll(user: any, id: string, start: Date, right: boolean, secPer = 2) {
  let t = start, last: any = null;
  const qs = await correctKeys(id);
  for (let i = 0; i < qs.length; i++) {
    const st = await D.duelState(actor(user), id, t);
    if (!st.ok || st.state.phase !== "play") throw new Error("not playing: " + JSON.stringify(st));
    t = at(secPer, t);
    const key = right ? qs[i]!.correctKey : qs[i]!.options.find((o) => o.key !== qs[i]!.correctKey)!.key;
    last = await D.duelAnswer(actor(user), id, i, key, t);
  }
  return { last, t };
}
describe("duels", () => {
  const D0 = new Date("2026-11-24T10:00:00Z");
  it("setup", async () => {
    await course();
    opp = await mk("STUDENT", "Daniel Rival"); third = await mk("STUDENT", "Third Party"); hidden = await mk("STUDENT", "Hidden Other", { leaderboardVisible: false }); outsider = await mk("STUDENT", "Visible Other");
    for (const s of [opp, third]) await db.enrollment.create({ data: { studentId: s.id, groupId: g1.id } });
    await db.enrollment.create({ data: { studentId: hidden.id, groupId: g2.id } }); await db.enrollment.create({ data: { studentId: outsider.id, groupId: g2.id } });
    await db.enrollment.create({ data: { studentId: hidden.id, groupId: g1.id } }).catch(() => {});
  });
  it("opponent search privacy: groupmates always, others only when allowed and visible", async () => {
    const names = async () => (await D.searchOpponents(actor(s1), "")).map((p) => p.name);
    let list = await names();
    expect(list).toContain("Daniel R."); expect(list).toContain("Visible O.");
    await db.user.update({ where: { id: opp.id }, data: { leaderboardVisible: false } });
    expect(await names()).toContain("Daniel R."); // hidden from leaderboards but still a groupmate
    await db.user.update({ where: { id: opp.id }, data: { leaderboardVisible: true } });
    await db.setting.upsert({ where: { key: "duelsAcrossGroups" }, create: { key: "duelsAcrossGroups", value: "false" }, update: { value: "false" } });
    list = await names();
    expect(list).toContain("Daniel R."); expect(list).not.toContain("Visible O.");
    await db.setting.delete({ where: { key: "duelsAcrossGroups" } });
    expect(JSON.stringify(await D.searchOpponents(actor(s1), "dan"))).not.toMatch(/Rival/); // only first name + last initial
  });
  it("full duel: same set for both, no leaks, 15 s rule, winner, XP, notifications, then results are revealed", async () => {
    const c = await D.createChallenge(actor(s1), opp.id, {}, "en", D0); if (!c.ok) throw new Error(JSON.stringify(c));
    expect(await D.createChallenge(actor(s1), opp.id, {}, "en", D0)).toMatchObject({ ok: false, code: "pairPending" });
    expect(await D.createChallenge(actor(s1), s1.id, {}, "en", D0)).toMatchObject({ ok: false, code: "self" });
    expect(await db.notification.count({ where: { userId: opp.id, type: "CHALLENGE_RECEIVED" } })).toBe(1);
    const keys = await correctKeys(c.id); expect(keys).toHaveLength(10);
    // the challenger plays; payloads never carry the correct key
    const st = await D.duelState(actor(s1), c.id, D0);
    if (!st.ok || st.state.phase !== "play") throw new Error("play");
    expect(JSON.stringify(st)).not.toMatch(/correctKey|correct/);
    // late answer (20 s) = wrong, even with the right key
    const late = await D.duelAnswer(actor(s1), c.id, 0, keys[0]!.correctKey, at(20, D0));
    expect(late).toMatchObject({ ok: true, correct: false });
    // answering a question that is not the current one is rejected
    expect(await D.duelAnswer(actor(s1), c.id, 5, keys[5]!.correctKey, at(21, D0))).toMatchObject({ ok: false, code: "badState" });
    // a non-participant gets "not found"
    expect(await D.duelState(actor(third), c.id, at(21, D0))).toMatchObject({ ok: false, code: "notFound" });
    // challenger finishes the remaining 9 correctly
    let t = at(21, D0);
    for (let i = 1; i < 10; i++) { await D.duelState(actor(s1), c.id, t); t = at(2, t); const r = await D.duelAnswer(actor(s1), c.id, i, keys[i]!.correctKey, t); expect(JSON.stringify(r)).not.toMatch(/correctKey/); }
    expect((await D.duelState(actor(s1), c.id, t) as any).state).toMatchObject({ phase: "waiting", score: 9 });
    // before the opponent finishes nothing is revealed
    const early = await D.duelResult(actor(s1), c.id);
    expect(early).toMatchObject({ completed: false }); expect(JSON.stringify(early)).not.toMatch(/correctKey/);
    // opponent: accept then play (same options order)
    expect((await D.duelState(actor(opp), c.id, t) as any).state.phase).toBe("lobby");
    expect(await D.acceptChallenge(actor(opp), c.id, t)).toEqual({ ok: true });
    const mine = (await D.duelState(actor(opp), c.id, t) as any).state.question;
    expect(mine.options.map((o: any) => o.key)).toEqual(keys[0]!.options.map((o) => o.key)); // same question, same option order
    const { last } = await playAll(opp, c.id, t, false);
    expect(last).toMatchObject({ ok: true, finished: true, xp: 5 });
    const res = await D.duelResult(actor(s1), c.id) as any;
    expect(res).toMatchObject({ completed: true, outcome: "win", you: { score: 9, xp: 15 }, them: { score: 0 } });
    expect(res.questions[0].correctKey).toBe(keys[0]!.correctKey);
    expect((await D.duelResult(actor(opp), c.id) as any).outcome).toBe("loss");
    expect(await D.duelResult(actor(third), c.id)).toBeNull();
    expect(await db.notification.count({ where: { type: "CHALLENGE_RESULT", userId: { in: [s1.id, opp.id] } } })).toBe(2);
    expect(await db.xpEvent.count({ where: { source: "DUEL", userId: s1.id } })).toBe(1);
    const lists = await D.listDuels(actor(s1), t); expect(lists!.won).toBe(1); expect(lists!.head2head[0]).toMatchObject({ wins: 1, losses: 0 });
  });
  it("anti-farming: only the first 3 duels against the same opponent per day give XP", async () => {
    const day = new Date("2026-11-25T10:00:00Z");
    const xp: number[] = [];
    for (let i = 0; i < 4; i++) {
      const base = at(i * 600, day);
      const c = await D.createChallenge(actor(s1), opp.id, {}, "en", base); if (!c.ok) throw new Error(JSON.stringify(c));
      const a = await playAll(s1, c.id, base, true);
      await D.acceptChallenge(actor(opp), c.id, a.t);
      const b = await playAll(opp, c.id, a.t, true, 3); // same score, slower: s1 wins on time
      xp.push((await db.challengeRun.findFirstOrThrow({ where: { challengeId: c.id, playerId: s1.id } })).xpAwarded);
      expect(b.last).toMatchObject({ finished: true });
    }
    expect(xp).toEqual([15, 15, 15, 0]);
  });
  it("tie on score and time is a draw (+8 each)", async () => {
    const day = new Date("2026-11-26T10:00:00Z");
    const c = await D.createChallenge(actor(s1), third.id, {}, "en", day); if (!c.ok) throw new Error("c");
    const a = await playAll(s1, c.id, day, true, 2); await D.acceptChallenge(actor(third), c.id, a.t); await playAll(third, c.id, a.t, true, 2);
    const r = await D.duelResult(actor(s1), c.id) as any;
    expect(r).toMatchObject({ outcome: "draw", you: { xp: 8 } });
  });
  it("unplayed challenges expire after 24 h without XP, both notified; declining works; the 6th open challenge is rejected", async () => {
    const day = new Date("2026-11-27T10:00:00Z");
    const c = await D.createChallenge(actor(s1), opp.id, {}, "en", day); if (!c.ok) throw new Error("c");
    expect(await D.expireChallenges(at(23 * 3600, day))).toBe(0);
    expect(await D.expireChallenges(at(24 * 3600 + 1, day))).toBe(1);
    expect((await db.challenge.findUniqueOrThrow({ where: { id: c.id } })).status).toBe("EXPIRED");
    expect(await db.notification.count({ where: { type: "CHALLENGE_EXPIRED", userId: { in: [s1.id, opp.id] } } })).toBe(2);
    expect(await D.acceptChallenge(actor(opp), c.id, at(24 * 3600 + 5, day))).toMatchObject({ ok: false });
    expect(await db.xpEvent.count({ where: { source: "DUEL", entityId: c.id } })).toBe(0);
    // decline
    const d = await D.createChallenge(actor(s1), opp.id, {}, "en", at(100, day)); if (!d.ok) throw new Error("d");
    expect(await D.declineChallenge(actor(third), d.id, at(101, day))).toMatchObject({ ok: false }); // not the opponent
    expect(await D.declineChallenge(actor(opp), d.id, at(101, day))).toEqual({ ok: true });
    // open challenge limit: 5 allowed, 6th rejected
    const many: any[] = [];
    for (let i = 0; i < 6; i++) many.push(await mk("STUDENT", `Many ${i}`));
    for (const m of many) await db.enrollment.create({ data: { studentId: m.id, groupId: g1.id } });
    const res: string[] = [];
    for (const m of many) { const r = await D.createChallenge(actor(s1), m.id, {}, "en", at(200, day)); res.push(r.ok ? "ok" : r.code); }
    expect(res).toEqual(["ok", "ok", "ok", "ok", "ok", "tooManyOpen"]);
  });
  it("duels can be switched off by the admin", async () => {
    await db.setting.upsert({ where: { key: "duelsEnabled" }, create: { key: "duelsEnabled", value: "false" }, update: { value: "false" } });
    expect(await D.createChallenge(actor(s1), outsider.id, {}, "en", new Date("2026-12-01T10:00:00Z"))).toMatchObject({ ok: false, code: "disabled" });
    expect(await D.searchOpponents(actor(s1), "")).toEqual([]);
    await db.setting.delete({ where: { key: "duelsEnabled" } });
  });
});
