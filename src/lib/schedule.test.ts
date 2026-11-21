import { describe, expect, it } from "vitest";
import {
  addDaysToKey, attendanceWindowPreview, DEFAULT_WINDOWS, detectConflicts, getCurrentLesson, getLessonsForDate, getNextLesson,
  localDateKey, localMinutes, localToUtc, localWeekday, minutesToTime, splitDuration, timeToMinutes, weekdayOfKey,
  type ConflictItem, type GroupLike,
} from "./schedule";

// 2026-11-23 is a Monday, 2026-11-22 a Sunday.
const g = (over: Partial<GroupLike> = {}): GroupLike => ({
  id: "g1", status: "ACTIVE", startDate: localToUtc("2026-01-01", "00:00"), endDate: null,
  schedule: [{ weekday: 1, startTime: "10:00", endTime: "11:30" }, { weekday: 3, startTime: "16:00", endTime: "17:30" }],
  ...over,
});

describe("Tashkent timezone helpers", () => {
  it("converts local wall time to UTC (UTC+5)", () => {
    expect(localToUtc("2026-11-23", "10:00").toISOString()).toBe("2026-11-23T05:00:00.000Z");
    expect(localToUtc("2026-11-23", "03:00").toISOString()).toBe("2026-11-22T22:00:00.000Z"); // previous UTC day
  });
  it("derives the local date across midnight", () => {
    expect(localDateKey(new Date("2026-11-22T18:59:59Z"))).toBe("2026-11-22");
    expect(localDateKey(new Date("2026-11-22T19:00:00Z"))).toBe("2026-11-23"); // 00:00 Tashkent
    expect(localWeekday(new Date("2026-11-22T19:00:00Z"))).toBe(1); // Monday
    expect(localWeekday(new Date("2026-11-22T18:00:00Z"))).toBe(0); // still Sunday
    expect(localMinutes(new Date("2026-11-22T19:30:00Z"))).toBe(30);
  });
  it("handles month and year rollovers", () => {
    expect(addDaysToKey("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysToKey("2028-02-28", 1)).toBe("2028-02-29");
    expect(weekdayOfKey("2026-11-23")).toBe(1);
    expect(localDateKey(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01");
  });
  it("parses and formats times", () => {
    expect(timeToMinutes("09:30")).toBe(570);
    expect(minutesToTime(570)).toBe("09:30");
    expect(minutesToTime(-30)).toBe("23:30");
    expect(() => timeToMinutes("25:00")).toThrow();
    expect(() => timeToMinutes("9:30")).toThrow();
  });
});

describe("getLessonsForDate", () => {
  it("returns lessons for the matching weekday as UTC instants", () => {
    const l = getLessonsForDate([g()], "2026-11-23");
    expect(l).toHaveLength(1);
    expect(l[0]!.startsAt.toISOString()).toBe("2026-11-23T05:00:00.000Z");
    expect(l[0]!.endsAt.toISOString()).toBe("2026-11-23T06:30:00.000Z");
  });
  it("uses the LOCAL date of an instant (Sunday 20:00 UTC is already Monday in Tashkent)", () => {
    expect(getLessonsForDate([g()], new Date("2026-11-22T20:00:00Z"))).toHaveLength(1);
    expect(getLessonsForDate([g()], new Date("2026-11-22T18:00:00Z"))).toHaveLength(0);
  });
  it("skips archived groups and dates outside the group range", () => {
    expect(getLessonsForDate([g({ status: "ARCHIVED" })], "2026-11-23")).toHaveLength(0);
    expect(getLessonsForDate([g({ startDate: localToUtc("2026-11-30", "00:00") })], "2026-11-23")).toHaveLength(0);
    expect(getLessonsForDate([g({ endDate: localToUtc("2026-11-20", "00:00") })], "2026-11-23")).toHaveLength(0);
    expect(getLessonsForDate([g({ endDate: localToUtc("2026-11-23", "00:00") })], "2026-11-23")).toHaveLength(1);
  });
  it("sorts several groups by start time", () => {
    const a = g({ id: "a", schedule: [{ weekday: 1, startTime: "14:00", endTime: "15:00" }] });
    const b = g({ id: "b", schedule: [{ weekday: 1, startTime: "08:00", endTime: "09:00" }] });
    expect(getLessonsForDate([a, b], "2026-11-23").map((x) => x.groupId)).toEqual(["b", "a"]);
  });
});

describe("getNextLesson / getCurrentLesson", () => {
  it("finds the next lesson later the same day", () => {
    const n = getNextLesson(g(), new Date("2026-11-23T04:00:00Z")); // 09:00 Tashkent Monday
    expect(n!.startsAt.toISOString()).toBe("2026-11-23T05:00:00.000Z");
  });
  it("rolls to the next scheduled weekday when today's lesson is over", () => {
    const n = getNextLesson(g(), new Date("2026-11-23T07:00:00Z")); // 12:00 Monday, lesson over
    expect(n!.dateKey).toBe("2026-11-25"); // Wednesday
    expect(n!.startTime).toBe("16:00");
  });
  it("is strict: a lesson starting exactly now is not 'next'", () => {
    const n = getNextLesson(g(), new Date("2026-11-23T05:00:00Z"));
    expect(n!.dateKey).toBe("2026-11-25");
  });
  it("wraps around the week and returns null when nothing is scheduled", () => {
    const n = getNextLesson(g(), new Date("2026-11-25T13:00:00Z")); // Wed 18:00 after the last lesson
    expect(n!.dateKey).toBe("2026-11-30");
    expect(getNextLesson(g({ schedule: [] }), new Date())).toBeNull();
    expect(getNextLesson(g({ status: "ARCHIVED" }), new Date("2026-11-23T04:00:00Z"))).toBeNull();
  });
  it("does not cross the group's end date", () => {
    expect(getNextLesson(g({ endDate: localToUtc("2026-11-24", "00:00") }), new Date("2026-11-23T07:00:00Z"))).toBeNull();
  });
  it("detects the lesson in progress", () => {
    expect(getCurrentLesson(g(), new Date("2026-11-23T05:30:00Z"))).not.toBeNull();
    expect(getCurrentLesson(g(), new Date("2026-11-23T06:30:00Z"))).toBeNull(); // end is exclusive
  });
  it("a late-night Tashkent lesson belongs to the local day, not the UTC day", () => {
    const late = g({ schedule: [{ weekday: 1, startTime: "00:30", endTime: "01:30" }] });
    const n = getNextLesson(late, new Date("2026-11-22T18:00:00Z")); // Sun 23:00 Tashkent
    expect(n!.startsAt.toISOString()).toBe("2026-11-22T19:30:00.000Z");
    expect(n!.dateKey).toBe("2026-11-23");
  });
});

const item = (o: Partial<ConflictItem>): ConflictItem => ({ groupId: "g1", teacherId: "t1", room: "101", weekday: 1, startTime: "10:00", endTime: "11:00", ...o });

describe("detectConflicts", () => {
  it("flags the same teacher in overlapping slots", () => {
    const c = detectConflicts([item({ groupId: "a", room: "1" }), item({ groupId: "b", room: "2", startTime: "10:30", endTime: "12:00" })]);
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ type: "teacher", from: "10:30", to: "11:00", weekday: 1 });
  });
  it("flags the same room (case and spacing insensitive) with different teachers", () => {
    const c = detectConflicts([item({ groupId: "a", teacherId: "t1", room: "Room  A" }), item({ groupId: "b", teacherId: "t2", room: "room a" })]);
    expect(c.map((x) => x.type)).toEqual(["room"]);
  });
  it("reports both teacher and room conflicts when both overlap", () => {
    const c = detectConflicts([item({ groupId: "a" }), item({ groupId: "b" })]);
    expect(c.map((x) => x.type).sort()).toEqual(["room", "teacher"]);
  });
  it("allows back-to-back lessons (touching ends)", () => {
    expect(detectConflicts([item({ groupId: "a" }), item({ groupId: "b", startTime: "11:00", endTime: "12:00" })])).toEqual([]);
  });
  it("ignores different weekdays, missing rooms and unassigned teachers", () => {
    expect(detectConflicts([item({ groupId: "a" }), item({ groupId: "b", weekday: 2 })])).toEqual([]);
    expect(detectConflicts([item({ groupId: "a", room: null, teacherId: "x" }), item({ groupId: "b", room: "", teacherId: "y" })])).toEqual([]);
    expect(detectConflicts([item({ groupId: "a", teacherId: null, room: "1" }), item({ groupId: "b", teacherId: null, room: "2" })])).toEqual([]);
  });
  it("flags overlapping slots inside one group as 'self'", () => {
    const c = detectConflicts([item({}), item({ startTime: "10:30", endTime: "11:30" })]);
    expect(c.map((x) => x.type)).toEqual(["self"]);
  });
  it("handles containment", () => {
    const c = detectConflicts([item({ groupId: "a", room: "1", startTime: "09:00", endTime: "13:00" }), item({ groupId: "b", room: "2", startTime: "10:00", endTime: "11:00" })]);
    expect(c[0]).toMatchObject({ from: "10:00", to: "11:00" });
  });
});

describe("attendanceWindowPreview", () => {
  it("matches the default example: 10:00 lesson -> check-in 09:30-10:20", () => {
    const p = attendanceWindowPreview("10:00", "11:30", DEFAULT_WINDOWS);
    expect(p).toEqual({ checkInOpens: "09:30", checkInCloses: "10:20", checkOutOpens: "11:20", checkOutCloses: "11:50" });
  });
  it("respects custom windows", () => {
    const p = attendanceWindowPreview("08:15", "09:00", { checkInOpensMinutesBefore: 45, checkInClosesMinutesAfter: 5, checkOutOpensMinutesBefore: 0, checkOutClosesMinutesAfter: 60 });
    expect(p.checkInOpens).toBe("07:30");
    expect(p.checkOutCloses).toBe("10:00");
  });
});

describe("splitDuration", () => {
  it("splits milliseconds", () => {
    expect(splitDuration(((1 * 24 + 2) * 3600 + 3 * 60 + 4) * 1000)).toEqual({ days: 1, hours: 2, minutes: 3, seconds: 4 });
    expect(splitDuration(-5)).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });
});
