import { describe, expect, it } from "vitest";
import { capacityState, checkEnroll } from "./capacity";
import { formatUzs, parseUzs } from "./format";
import { normalizeSearch } from "./search";
import { generateTempPassword } from "./temp-password";
import { groupSchema, studentSchema, teacherSchema } from "./validation-admin";

describe("capacity rules", () => {
  it("computes state", () => {
    expect(capacityState(5, 15)).toMatchObject({ free: 10, full: false, over: false, pct: 33 });
    expect(capacityState(15, 15)).toMatchObject({ free: 0, full: true, over: false, pct: 100 });
    expect(capacityState(17, 15)).toMatchObject({ free: 0, full: true, over: true, pct: 100 });
  });
  it("allows enrolling up to capacity without confirmation", () => {
    expect(checkEnroll(10, 15, 5)).toEqual({ ok: true, overBy: 0, needsConfirm: false });
  });
  it("requires confirmation to exceed capacity", () => {
    expect(checkEnroll(10, 15, 6)).toEqual({ ok: false, overBy: 1, needsConfirm: true });
    expect(checkEnroll(10, 15, 6, true)).toEqual({ ok: true, overBy: 1, needsConfirm: false });
    expect(checkEnroll(15, 15, 1).needsConfirm).toBe(true);
  });
});

describe("temp password", () => {
  it("is strong, readable and random", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = generateTempPassword();
      expect(p).toHaveLength(12);
      expect(p).toMatch(/[a-z]/); expect(p).toMatch(/[A-Z]/); expect(p).toMatch(/\d/); expect(p).toMatch(/[-_#@!]/);
      expect(p).not.toMatch(/[0O1lIi]/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });
});

describe("search + money formatting", () => {
  it("normalizes case, spaces and Uzbek apostrophes", () => {
    expect(normalizeSearch("  GʻULOM   Oʻrinboyev ")).toBe("g'ulom o'rinboyev");
    expect(normalizeSearch("G‘ulom")).toBe(normalizeSearch("G'ULOM"));
    expect(normalizeSearch("МАДИНА")).toBe("мадина");
  });
  it("formats and parses UZS", () => {
    expect(formatUzs(1200000)).toBe("1 200 000");
    expect(formatUzs(950)).toBe("950");
    expect(parseUzs("1 200 000")).toBe(1200000);
    expect(parseUzs("")).toBe(0);
  });
});

const baseGroup = {
  name: "IELTS 6.5", level: "B2", teacherId: "t1", room: "101", capacity: 12, monthlyFee: 600000,
  startDate: "2026-12-01", endDate: "", status: "ACTIVE",
  checkInOpensMinutesBefore: 30, checkInClosesMinutesAfter: 20, checkOutOpensMinutesBefore: 10, checkOutClosesMinutesAfter: 20,
  schedule: [{ weekday: 1, startTime: "10:00", endTime: "11:30" }],
};
const keys = (r: { error?: { issues: { path: PropertyKey[]; message: string }[] } }) => Object.fromEntries((r.error?.issues ?? []).map((i) => [i.path.join("."), i.message]));

describe("validation: group / teacher / student", () => {
  it("accepts a valid group", () => {
    const r = groupSchema.safeParse(baseGroup);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.endDate).toBeNull();
  });
  it("requires at least one slot and valid times", () => {
    expect(keys(groupSchema.safeParse({ ...baseGroup, schedule: [] }))).toMatchObject({ schedule: "scheduleRequired" });
    expect(keys(groupSchema.safeParse({ ...baseGroup, schedule: [{ weekday: 1, startTime: "11:00", endTime: "10:00" }] }))).toMatchObject({ "schedule.0.endTime": "endBeforeStart" });
    expect(groupSchema.safeParse({ ...baseGroup, schedule: [{ weekday: 7, startTime: "10:00", endTime: "11:00" }] }).success).toBe(false);
    expect(groupSchema.safeParse({ ...baseGroup, schedule: [{ weekday: 1, startTime: "9:00", endTime: "10:00" }] }).success).toBe(false);
  });
  it("validates capacity, fee, level and dates", () => {
    expect(keys(groupSchema.safeParse({ ...baseGroup, capacity: 0 }))).toMatchObject({ capacity: "capacityInvalid" });
    expect(keys(groupSchema.safeParse({ ...baseGroup, monthlyFee: -1 }))).toMatchObject({ monthlyFee: "feeInvalid" });
    expect(groupSchema.safeParse({ ...baseGroup, level: "Z9" }).success).toBe(false);
    expect(keys(groupSchema.safeParse({ ...baseGroup, endDate: "2026-11-01" }))).toMatchObject({ endDate: "endDateBeforeStart" });
    expect(groupSchema.safeParse({ ...baseGroup, status: "ARCHIVED" }).success).toBe(false);
  });
  it("teacher: normalizes phone, optional email", () => {
    const r = teacherSchema.safeParse({ fullName: "Dilnoza Aliyeva", phone: "91 234 56 78", email: "", bio: "" });
    expect(r.success && r.data.phone).toBe("+998912345678");
    expect(r.success && r.data.email).toBeNull();
    expect(teacherSchema.safeParse({ fullName: "D", phone: "1" }).success).toBe(false);
  });
  it("student: group optional, guardian validated", () => {
    const r = studentSchema.safeParse({ fullName: "Ali Valiyev", phone: "+998 90 111 22 33", dateOfBirth: "2012-01-01", guardianPhone: "", groupId: "" });
    expect(r.success && r.data.groupId).toBeNull();
    expect(studentSchema.safeParse({ fullName: "Ali Valiyev", phone: "+998 90 111 22 33", dateOfBirth: "2012-01-01", guardianPhone: "12" }).success).toBe(false);
  });
});

import { formatDay, scheduleSummary, weekdayName } from "./weekday";
describe("locale-stable names (no Intl, so server and client always match)", () => {
  it("weekday names per language, 0 = Sunday", () => {
    expect(weekdayName("en", 1)).toBe("Mon");
    expect(weekdayName("uz", 1, "long")).toBe("Dushanba");
    expect(weekdayName("ru", 0, "long")).toBe("Воскресенье");
    expect(weekdayName("xx", 3)).toBe("Wed");
  });
  it("formats dates in the Tashkent timezone", () => {
    expect(formatDay("en", "2026-11-22T20:00:00Z")).toBe("23 Nov 2026"); // already Monday in Tashkent
    expect(formatDay("uz", "2026-01-05T00:00:00Z")).toBe("5 yan 2026");
    expect(formatDay("ru", new Date("2026-12-31T20:00:00Z"))).toBe("1 янв. 2027");
  });
  it("summarizes schedules Monday-first and merges equal times", () => {
    expect(scheduleSummary("en", [{ weekday: 3, startTime: "10:00", endTime: "11:30" }, { weekday: 1, startTime: "10:00", endTime: "11:30" }, { weekday: 0, startTime: "09:00", endTime: "10:00" }])).toBe("Mon, Wed 10:00–11:30 · Sun 09:00–10:00");
  });
});
