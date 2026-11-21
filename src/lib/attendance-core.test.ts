import { describe, expect, it } from "vitest";
import {
  absentRun, attendancePercent, attendanceStreak, inWindow, isEligible, lateMinutes, lessonKey, lessonsAround, lessonWindows, nextLessonAfter,
  phaseOf, planFinalization, resolveScan, type EnrolledPeriod, type FinalRecord, type GroupForAttendance, type LessonCtx, type RecordState,
} from "./attendance-core";
import { DEFAULT_WINDOWS, localToUtc } from "./schedule";

// Monday 2026-11-23. Tashkent is UTC+5, so 10:00 local = 05:00Z.
const D = "2026-11-23";
const at = (hhmm: string, sec = 0, date = D) => new Date(localToUtc(date, hhmm).getTime() + sec * 1000);

const group = (over: Partial<GroupForAttendance> = {}): GroupForAttendance => ({
  id: "g1", name: "Group 1", status: "ACTIVE", startDate: localToUtc("2026-01-01", "00:00"), endDate: null,
  schedule: [{ id: "s1", weekday: 1, startTime: "10:00", endTime: "11:00" }], ...DEFAULT_WINDOWS, checkOutPolicy: "REQUIRED", ...over,
});
const lessons = (groups: GroupForAttendance[], now: Date, cancelled: string[] = []) => lessonsAround(groups, new Set(cancelled), now);
const rec = (over: Partial<RecordState> = {}): RecordState => ({ status: "PRESENT", checkInAt: at("09:40"), checkOutAt: null, source: "QR", ...over });
const key = (gid = "g1", sid = "s1", d = D) => lessonKey(gid, sid, d);

describe("window calculation (10:00 lesson, defaults 30/20 and 10/20)", () => {
  const l = lessons([group()], at("09:00"))[0]!;
  it("computes the four instants", () => {
    const w = l.windows;
    expect(w.checkInOpensAt.toISOString()).toBe("2026-11-23T04:30:00.000Z");   // 09:30
    expect(w.checkOutOpensAt.toISOString()).toBe("2026-11-23T05:50:00.000Z");  // 10:50
    expect(new Date(w.checkInClosesAt.getTime() + 1).toISOString()).toBe("2026-11-23T05:21:00.000Z");  // closes at the end of 10:20
    expect(new Date(w.checkOutClosesAt.getTime() + 1).toISOString()).toBe("2026-11-23T06:21:00.000Z"); // closes at the end of 11:20
  });
  it("check-in is inclusive at both ends, to the second", () => {
    const w = l.windows;
    expect(inWindow(at("09:29", 59), w.checkInOpensAt, w.checkInClosesAt)).toBe(false);
    expect(inWindow(at("09:30", 0), w.checkInOpensAt, w.checkInClosesAt)).toBe(true);
    expect(inWindow(at("10:20", 0), w.checkInOpensAt, w.checkInClosesAt)).toBe(true);
    expect(inWindow(at("10:20", 59), w.checkInOpensAt, w.checkInClosesAt)).toBe(true);
    expect(inWindow(at("10:21", 0), w.checkInOpensAt, w.checkInClosesAt)).toBe(false);
  });
  it("custom windows per group", () => {
    const w = lessonWindows(l, { checkInOpensMinutesBefore: 5, checkInClosesMinutesAfter: 0, checkOutOpensMinutesBefore: 0, checkOutClosesMinutesAfter: 5 });
    expect(w.checkInOpensAt.toISOString()).toBe("2026-11-23T04:55:00.000Z");
    expect(inWindow(at("10:00", 30), w.checkInOpensAt, w.checkInClosesAt)).toBe(true);
    expect(inWindow(at("10:01", 0), w.checkInOpensAt, w.checkInClosesAt)).toBe(false);
  });
  it("phases follow the clock", () => {
    const p = (hhmm: string, s = 0) => phaseOf(l, at(hhmm, s));
    expect(p("09:29", 59)).toBe("upcoming");
    expect(p("09:30")).toBe("checkin_open");
    expect(p("10:20", 59)).toBe("checkin_open");
    expect(p("10:21")).toBe("in_progress");
    expect(p("10:49", 59)).toBe("in_progress");
    expect(p("10:50")).toBe("checkout_open");
    expect(p("11:20", 59)).toBe("checkout_open");
    expect(p("11:21")).toBe("finished");
    expect(phaseOf({ ...l, cancelled: true }, at("10:05"))).toBe("cancelled");
  });
});

describe("lateMinutes", () => {
  const start = at("10:00");
  it("is 0 when early or within the first minute, then counts whole minutes", () => {
    expect(lateMinutes(start, at("09:45"))).toBe(0);
    expect(lateMinutes(start, at("10:00", 59))).toBe(0);
    expect(lateMinutes(start, at("10:01"))).toBe(1);
    expect(lateMinutes(start, at("10:12"))).toBe(12);
    expect(lateMinutes(start, at("10:12", 59))).toBe(12);
    expect(lateMinutes(start, at("10:20", 30))).toBe(20);
  });
});

describe("scan resolution", () => {
  const L = lessons([group()], at("09:00"));
  const none = new Map<string, RecordState>();

  it("rule 4: no window open -> none (before and after)", () => {
    expect(resolveScan(L, none, at("09:29", 59)).type).toBe("none");
    expect(resolveScan(L, none, at("10:21")).type).toBe("none");   // check-in closed, check-out not yet open
    expect(resolveScan(L, none, at("11:21")).type).toBe("none");   // everything closed
  });
  it("rule 2: check-in window open -> PRESENT, on time", () => {
    const d = resolveScan(L, none, at("09:31"));
    expect(d.type).toBe("record");
    if (d.type === "record") expect(d.option).toMatchObject({ action: "checkin", lateMinutes: 0 });
  });
  it("rule 2: arriving after the start is still PRESENT with lateMinutes", () => {
    const d = resolveScan(L, none, at("10:12"));
    if (d.type === "record") expect(d.option).toMatchObject({ action: "checkin", lateMinutes: 12 }); else throw new Error("expected record");
  });
  it("window ends are inclusive: 10:20:59 works, 10:21:00 does not", () => {
    expect(resolveScan(L, none, at("10:20", 59)).type).toBe("record");
    expect(resolveScan(L, none, at("10:21", 0)).type).toBe("none");
  });
  it("rule 3: scanning again in the same window does not duplicate", () => {
    const d = resolveScan(L, new Map([[key(), rec({ checkInAt: at("09:41") })]]), at("09:50"));
    expect(d).toMatchObject({ type: "already", kind: "checkin" });
    if (d.type === "already") expect(d.at?.toISOString()).toBe(at("09:41").toISOString());
  });
  it("rule 1: checked in + check-out window open -> check-out", () => {
    const d = resolveScan(L, new Map([[key(), rec()]]), at("10:55"));
    if (d.type === "record") expect(d.option.action).toBe("checkout"); else throw new Error("expected record");
    const late = resolveScan(L, new Map([[key(), rec()]]), at("11:15"));
    if (late.type === "record") expect(late.option.action).toBe("checkout"); else throw new Error("expected record");
  });
  it("rule 3: scanning again after a check-out says already (checkout)", () => {
    const d = resolveScan(L, new Map([[key(), rec({ checkOutAt: at("10:52") })]]), at("10:58"));
    expect(d).toMatchObject({ type: "already", kind: "checkout" });
  });
  it("rule 5: check-out window open but never checked in -> check-out time only", () => {
    const d = resolveScan(L, none, at("10:55"));
    if (d.type === "record") expect(d.option.action).toBe("checkout_only"); else throw new Error("expected record");
  });
  it("rule 5 also applies when a SYSTEM absence already exists", () => {
    const d = resolveScan(L, new Map([[key(), rec({ status: "ABSENT", checkInAt: null, source: "SYSTEM" })]]), at("10:55"));
    if (d.type === "record") expect(d.option.action).toBe("checkout_only"); else throw new Error("expected record");
  });
  it("a teacher's MANUAL record is never changed by a scan", () => {
    for (const status of ["PRESENT", "ABSENT", "EXCUSED"]) {
      const d = resolveScan(L, new Map([[key(), rec({ status, source: "MANUAL", checkInAt: null })]]), at("09:40"));
      expect(d).toMatchObject({ type: "already", kind: "manual" });
    }
  });
  it("cancelled lessons have no windows", () => {
    const c = lessons([group()], at("09:00"), [key()]);
    expect(resolveScan(c, none, at("09:40")).type).toBe("none");
    expect(resolveScan(c, none, at("10:55")).type).toBe("none");
  });
});

describe("students in several groups", () => {
  const g1 = group();
  const g2 = group({ id: "g2", name: "Group 2", schedule: [{ id: "s2", weekday: 1, startTime: "14:00", endTime: "15:00" }] });
  const both = lessons([g1, g2], at("09:00"));

  it("each scan is matched to the group whose window is open", () => {
    const morning = resolveScan(both, new Map(), at("09:35"));
    const afternoon = resolveScan(both, new Map(), at("13:40"));
    if (morning.type !== "record" || afternoon.type !== "record") throw new Error("expected records");
    expect(morning.option.lesson.groupId).toBe("g1");
    expect(afternoon.option.lesson.groupId).toBe("g2");
  });
  it("rule 6: two lessons open at once -> the student chooses", () => {
    const clash = lessons([g1, group({ id: "g3", name: "Group 3", schedule: [{ id: "s3", weekday: 1, startTime: "10:15", endTime: "11:15" }] })], at("09:00"));
    const d = resolveScan(clash, new Map(), at("10:10"));
    expect(d.type).toBe("choose");
    if (d.type === "choose") expect(d.options.map((o) => o.lesson.groupId).sort()).toEqual(["g1", "g3"]);
    const picked = resolveScan(clash, new Map(), at("10:10"), key("g3", "s3"));
    if (picked.type === "record") expect(picked.option.lesson.groupId).toBe("g3"); else throw new Error("expected record");
  });
  it("back-to-back lessons: check-out of the first and check-in of the second at 10:55 -> choice", () => {
    const g4 = group({ id: "g4", name: "Group 4", schedule: [{ id: "s4", weekday: 1, startTime: "11:00", endTime: "12:00" }] });
    const L = lessons([g1, g4], at("09:00"));
    const d = resolveScan(L, new Map([[key(), rec()]]), at("10:55"));
    expect(d.type).toBe("choose");
    if (d.type === "choose") expect(d.options.map((o) => o.action).sort()).toEqual(["checkin", "checkout"]);
  });
  it("a bogus choice is ignored (cannot pick a lesson that is not open)", () => {
    const d = resolveScan(both, new Map(), at("09:35"), key("g2", "s2"));
    if (d.type === "record") expect(d.option.lesson.groupId).toBe("g1"); else throw new Error("expected record");
  });
  it("only ACTIVE groups produce lessons", () => {
    expect(lessons([group({ status: "PLANNED" })], at("09:00"))).toHaveLength(0);
    expect(lessons([group({ status: "ARCHIVED" })], at("09:00"))).toHaveLength(0);
  });
  it("finds the next non-cancelled lesson", () => {
    const L = lessons([g1, g2], at("09:00"));
    expect(nextLessonAfter(L, at("10:30"))?.groupId).toBe("g2");
    const cancelled = lessons([g1, g2], at("09:00"), [key("g2", "s2")]);
    expect(nextLessonAfter(cancelled, at("10:30"))).toBeNull(); // nothing else within the +-1 day window; the DB layer searches further
  });
});

describe("a lesson just after midnight (windows reach into the previous day)", () => {
  const night = group({ schedule: [{ id: "n1", weekday: 2, startTime: "00:20", endTime: "01:20" }] }); // Tuesday 00:20
  it("check-in opens at 23:50 on the previous (Monday) local date", () => {
    const now = at("23:55"); // Monday 23:55 local
    const L = lessons([night], now);
    const d = resolveScan(L, new Map(), now);
    if (d.type === "record") expect(d.option.lesson.dateKey).toBe("2026-11-24"); else throw new Error("expected record");
  });
});

/* ------------------------------- finalization ------------------------------- */

describe("finalization", () => {
  const L = lessons([group()], at("09:00"))[0]!;
  const joined = (hhmm = "2026-01-05") => localToUtc(hhmm.length > 5 ? hhmm : D, hhmm.length > 5 ? "00:00" : hhmm);
  const students = (ids: string[]): EnrolledPeriod[] => ids.map((studentId) => ({ studentId, joinedAt: joined(), leftAt: null }));
  const fr = (over: Partial<FinalRecord> = {}): FinalRecord => ({ status: "PRESENT", source: "QR", checkInAt: at("09:40"), checkOutAt: at("10:55"), noCheckOut: false, ...over });

  it("does nothing while the check-in window is still open", () => {
    expect(planFinalization(L, students(["a", "b"]), new Map(), at("10:20", 59))).toEqual({ createAbsent: [], noCheckOut: [] });
  });
  it("marks everyone without a record ABSENT once the check-in window has closed", () => {
    const plan = planFinalization(L, students(["a", "b", "c"]), new Map([["a", fr()]]), at("10:21"));
    expect(plan.createAbsent.sort()).toEqual(["b", "c"]);
  });
  it("is idempotent: after applying the plan a second run is empty", () => {
    const recs = new Map<string, FinalRecord>([["a", fr()]]);
    const first = planFinalization(L, students(["a", "b"]), recs, at("12:00"));
    for (const id of first.createAbsent) recs.set(id, fr({ status: "ABSENT", source: "SYSTEM", checkInAt: null, checkOutAt: null }));
    expect(planFinalization(L, students(["a", "b"]), recs, at("12:00"))).toEqual({ createAbsent: [], noCheckOut: [] });
  });
  it("gives no absence to students who joined after the window closed or left before the lesson", () => {
    const enrolled: EnrolledPeriod[] = [
      { studentId: "late-joiner", joinedAt: at("10:30"), leftAt: null },                 // joined after the check-in window closed
      { studentId: "just-in-time", joinedAt: at("10:20", 30), leftAt: null },            // joined while the window was still open
      { studentId: "left-before", joinedAt: joined(), leftAt: at("09:00") },             // left before the lesson started
      { studentId: "left-after", joinedAt: joined(), leftAt: at("12:00") },
      { studentId: "joined-later-date", joinedAt: localToUtc("2026-12-01", "09:00"), leftAt: null },
    ];
    expect(planFinalization(L, enrolled, new Map(), at("12:00")).createAbsent.sort()).toEqual(["just-in-time", "left-after"]);
    expect(isEligible(enrolled[0]!, L)).toBe(false);
  });
  it("a student with two enrollment periods counts once", () => {
    const enrolled: EnrolledPeriod[] = [{ studentId: "x", joinedAt: joined(), leftAt: at("08:00", 0, "2026-11-10") }, { studentId: "x", joinedAt: at("08:00", 0, "2026-11-15"), leftAt: null }];
    expect(planFinalization(L, enrolled, new Map(), at("12:00")).createAbsent).toEqual(["x"]);
  });
  it("never touches MANUAL records", () => {
    const recs = new Map<string, FinalRecord>([
      ["m1", fr({ source: "MANUAL", checkOutAt: null })],
      ["m2", fr({ source: "MANUAL", status: "ABSENT", checkInAt: null, checkOutAt: null })],
    ]);
    expect(planFinalization(L, students(["m1", "m2", "z"]), recs, at("12:00"))).toEqual({ createAbsent: ["z"], noCheckOut: [] });
  });
  it("skips cancelled lessons completely", () => {
    expect(planFinalization({ ...L, cancelled: true }, students(["a"]), new Map(), at("12:00"))).toEqual({ createAbsent: [], noCheckOut: [] });
  });
  it("checkOutPolicy REQUIRED: PRESENT without check-out becomes ABSENT after the check-out window", () => {
    const recs = new Map([["a", fr({ checkOutAt: null })]]);
    expect(planFinalization(L, students(["a"]), recs, at("11:20", 59)).noCheckOut).toEqual([]);
    expect(planFinalization(L, students(["a"]), recs, at("11:21")).noCheckOut).toEqual([{ studentId: "a", makeAbsent: true }]);
  });
  it("checkOutPolicy FLAG_ONLY: stays PRESENT, flagged", () => {
    const flag = { ...L, checkOutPolicy: "FLAG_ONLY" as const };
    expect(planFinalization(flag, students(["a"]), new Map([["a", fr({ checkOutAt: null })]]), at("12:00")).noCheckOut).toEqual([{ studentId: "a", makeAbsent: false }]);
  });
  it("noCheckOut policy is idempotent for both values", () => {
    expect(planFinalization(L, students(["a"]), new Map([["a", fr({ checkOutAt: null, status: "ABSENT", noCheckOut: true })]]), at("12:00")).noCheckOut).toEqual([]);
    expect(planFinalization(L, students(["a"]), new Map([["a", fr({ checkOutAt: null, noCheckOut: true })]]), at("12:00")).noCheckOut).toEqual([]);
  });
  it("EXCUSED and records with a check-out are left alone", () => {
    const recs = new Map([["e", fr({ status: "EXCUSED", checkOutAt: null })], ["ok", fr()]]);
    expect(planFinalization(L, students(["e", "ok"]), recs, at("12:00")).noCheckOut).toEqual([]);
  });
});

describe("statistics", () => {
  it("percentage ignores EXCUSED and handles empty input", () => {
    expect(attendancePercent([])).toBeNull();
    expect(attendancePercent([{ status: "EXCUSED" }])).toBeNull();
    expect(attendancePercent([{ status: "PRESENT" }, { status: "PRESENT" }, { status: "ABSENT" }, { status: "EXCUSED" }])).toBe(67);
    expect(attendancePercent([{ status: "ABSENT" }])).toBe(0);
  });
  it("streak counts consecutive PRESENT, skips EXCUSED, ends on ABSENT", () => {
    expect(attendanceStreak([{ status: "PRESENT" }, { status: "EXCUSED" }, { status: "PRESENT" }, { status: "ABSENT" }, { status: "PRESENT" }])).toBe(2);
    expect(attendanceStreak([{ status: "ABSENT" }, { status: "PRESENT" }])).toBe(0);
    expect(attendanceStreak([])).toBe(0);
  });
  it("detects a run of absences", () => {
    expect(absentRun([{ status: "ABSENT" }, { status: "ABSENT" }, { status: "EXCUSED" }, { status: "ABSENT" }, { status: "PRESENT" }])).toBe(3);
    expect(absentRun([{ status: "PRESENT" }, { status: "ABSENT" }])).toBe(0);
  });
});
