import { describe, expect, it } from "vitest";
import { agingBucket, agingSummary, attendanceTally, averageLateness, countBy, maxAbsentRun, monthOfInstant, monthsBetween, normalizeRange, percentOf, presetRange, rangeInstants, sumByMonth } from "./report-core";
import { redactMetadata, flattenMetadata, parseMetadata } from "./audit-core";

describe("date presets (Asia/Tashkent)", () => {
  // 2026-12-31 20:30 UTC is already 2027-01-01 01:30 in Tashkent
  const now = new Date("2026-12-31T20:30:00Z");
  it("this month / last month / this quarter follow the Tashkent calendar", () => {
    expect(presetRange("thisMonth", now)).toEqual({ from: "2027-01-01", to: "2027-01-31" });
    expect(presetRange("lastMonth", now)).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(presetRange("thisQuarter", now)).toEqual({ from: "2027-01-01", to: "2027-03-31" });
    expect(presetRange("thisQuarter", new Date("2026-08-15T10:00:00Z"))).toEqual({ from: "2026-07-01", to: "2026-09-30" });
    expect(presetRange("thisMonth", new Date("2028-02-10T10:00:00Z")).to).toBe("2028-02-29"); // leap year
    expect(presetRange("lastMonth", new Date("2027-01-10T10:00:00Z"))).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
  it("custom ranges are repaired: swapped, invalid, too long", () => {
    expect(normalizeRange("2027-03-10", "2027-03-01", "2027-03-20")).toEqual({ from: "2027-03-01", to: "2027-03-10" });
    expect(normalizeRange("garbage", undefined, "2027-03-20")).toEqual({ from: "2027-03-01", to: "2027-03-20" });
    expect(normalizeRange("2020-01-01", "2027-03-20", "2027-03-20").from).toBe("2026-02-13");
    expect(presetRange("custom", now, { from: "2027-01-05", to: "2027-01-06" })).toEqual({ from: "2027-01-05", to: "2027-01-06" });
  });
  it("instants cover whole Tashkent days; payments near midnight land in the right month", () => {
    const r = rangeInstants("2027-01-01", "2027-01-31");
    expect(r.gte.toISOString()).toBe("2026-12-31T19:00:00.000Z"); expect(r.lt.toISOString()).toBe("2027-01-31T19:00:00.000Z");
    expect(monthOfInstant(new Date("2026-12-31T18:59:00Z"))).toBe("2026-12"); expect(monthOfInstant(new Date("2026-12-31T19:00:00Z"))).toBe("2027-01");
    const m = sumByMonth([{ at: new Date("2026-12-31T18:59:00Z"), amount: 100 }, { at: new Date("2026-12-31T19:00:00Z"), amount: 250 }, { at: new Date("2027-01-15T10:00:00Z"), amount: 50 }]);
    expect(m.get("2026-12")).toBe(100); expect(m.get("2027-01")).toBe(300);
    expect(monthsBetween("2026-11-15", "2027-02-01")).toEqual(["2026-11", "2026-12", "2027-01", "2027-02"]);
  });
});

describe("attendance aggregations", () => {
  it("rate, absent runs and lateness", () => {
    const t = attendanceTally([{ status: "PRESENT" }, { status: "PRESENT" }, { status: "ABSENT" }, { status: "EXCUSED" }]);
    expect(t).toMatchObject({ present: 2, absent: 1, excused: 1, total: 4, rate: 67 }); // excused is not in the denominator
    expect(attendanceTally([{ status: "EXCUSED" }]).rate).toBeNull();
    expect(attendanceTally([]).rate).toBeNull();
    expect(maxAbsentRun(["PRESENT", "ABSENT", "ABSENT", "ABSENT", "PRESENT", "ABSENT"])).toBe(3);
    expect(maxAbsentRun(["ABSENT", "ABSENT", "EXCUSED", "ABSENT"])).toBe(2);
    expect(maxAbsentRun([])).toBe(0);
    expect(averageLateness([{ status: "PRESENT", lateMinutes: 10 }, { status: "PRESENT", lateMinutes: 5 }, { status: "PRESENT", lateMinutes: 0 }, { status: "ABSENT", lateMinutes: 30 }])).toBe(7.5);
    expect(averageLateness([{ status: "PRESENT", lateMinutes: 0 }])).toBeNull();
    expect(percentOf(1, 3)).toBe(33.3); expect(countBy(["a", "b", "a"], (x) => x).get("a")).toBe(2);
  });
});

describe("debt aging buckets", () => {
  it("1-7, 8-30, 31+ days overdue; not overdue = none", () => {
    expect([0, -3, 1, 7, 8, 30, 31, 400].map(agingBucket)).toEqual([null, null, "1-7", "1-7", "8-30", "8-30", "31+", "31+"]);
  });
  it("sums outstanding amounts and counts distinct students per bucket", () => {
    const today = "2027-03-31";
    const r = agingSummary([
      { studentId: "a", dueDate: "2027-03-27", outstanding: 100 }, { studentId: "a", dueDate: "2027-03-25", outstanding: 50 }, // 4 and 6 days
      { studentId: "b", dueDate: "2027-03-10", outstanding: 300 }, // 21 days
      { studentId: "c", dueDate: "2027-01-01", outstanding: 700 }, // 89 days
      { studentId: "d", dueDate: "2027-04-02", outstanding: 999 }, // not due yet
      { studentId: "e", dueDate: "2027-03-01", outstanding: 0 }, // paid
    ], today);
    expect(r).toEqual([{ bucket: "1-7", amount: 150, students: 1, invoices: 2 }, { bucket: "8-30", amount: 300, students: 1, invoices: 1 }, { bucket: "31+", amount: 700, students: 1, invoices: 1 }]);
  });
});

describe("audit redaction", () => {
  it("redacts password / hash / token-like keys and bcrypt strings, recursively", () => {
    const r = redactMetadata({ a: 1, password: "x", nested: { tempPassword: "y", passwordHash: "z", ok: "fine", list: [{ token: "t" }] }, v: "$2b$10$abcdefghijklmnopqrstuv", apiKey: "k", note: "hello" }) as Record<string, any>;
    expect(r.password).toBe("[redacted]"); expect(r.nested.tempPassword).toBe("[redacted]"); expect(r.nested.passwordHash).toBe("[redacted]"); expect(r.nested.list[0].token).toBe("[redacted]");
    expect(r.v).toBe("[redacted]"); expect(r.apiKey).toBe("[redacted]"); expect(r.note).toBe("hello"); expect(r.a).toBe(1); expect(r.nested.ok).toBe("fine");
    expect(JSON.stringify(r)).not.toMatch(/"x"|"y"|"z"|abcdefgh/);
  });
  it("parses broken JSON safely and flattens readable text", () => {
    expect(parseMetadata("{bad")).toEqual({});
    expect(flattenMetadata({ from: "A", to: { x: 1 }, ids: [1, 2] })).toBe("from=A; to.x=1; ids=1,2");
    expect(flattenMetadata(parseMetadata('{"password":"secret","k":"v"}'))).toBe("password=[redacted]; k=v");
  });
});
