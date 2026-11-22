import { describe, expect, it } from "vitest";
import { localDateKey } from "./schedule";
import {
  baseStatus, previewAllocation,
  addDays, allocatePayments, diffDays, effectiveBillingDay, formatMoney, invoiceStatus, isYmd, parseMoney, periodEndFor, planPeriods,
} from "./billing-core";

describe("dates", () => {
  it("adds days across months, years and leap days", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(diffDays("2026-03-01", "2026-04-01")).toBe(31);
  });
  it("validates real dates only", () => { expect(isYmd("2026-02-30")).toBe(false); expect(isYmd("2026-02-28")).toBe(true); });
});

describe("billing day and periods", () => {
  it("defaults to the joining day, capped at 28, unless the admin set one", () => {
    expect(effectiveBillingDay(null, "2026-03-10")).toBe(10);
    expect(effectiveBillingDay(undefined, "2026-01-31")).toBe(28);
    expect(effectiveBillingDay(15, "2026-03-10")).toBe(15);
    expect(effectiveBillingDay(0, "2026-03-10")).toBe(10);
  });
  it("a period starting on the billing day runs to the day before the same day next month", () => {
    expect(periodEndFor("2026-03-10", 10)).toBe("2026-04-09");
    expect(periodEndFor("2026-01-28", 28)).toBe("2026-02-27");
    expect(periodEndFor("2026-12-05", 5)).toBe("2027-01-04");
  });
  it("never creates a period shorter than 20 days", () => {
    expect(periodEndFor("2026-02-10", 15)).toBe("2026-03-14"); // Feb 15 would be 5 days: skip to Mar 15
    expect(periodEndFor("2026-02-10", 5)).toBe("2026-03-04"); // 23 days
    expect(periodEndFor("2026-01-31", 28)).toBe("2026-02-27");
  });
  it("generates contiguous periods from the joining day up to the horizon", () => {
    const p = planPeriods({ joined: "2026-01-10", billingDay: null, horizon: "2026-03-12" });
    expect(p.map((x) => x.periodStart)).toEqual(["2026-01-10", "2026-02-10", "2026-03-10"]);
    expect(p[0]).toEqual({ periodStart: "2026-01-10", periodEnd: "2026-02-09", dueDate: "2026-01-10" });
    for (let i = 1; i < p.length; i++) expect(addDays(p[i - 1]!.periodEnd, 1)).toBe(p[i]!.periodStart);
  });
  it("continues after the last existing invoice and is empty when nothing is due", () => {
    const more = planPeriods({ joined: "2026-01-10", billingDay: null, lastEnd: "2026-02-09", horizon: "2026-03-12" });
    expect(more.map((x) => x.periodStart)).toEqual(["2026-02-10", "2026-03-10"]);
    expect(planPeriods({ joined: "2026-01-10", billingDay: null, lastEnd: "2026-03-09", horizon: "2026-03-12" }).map((x) => x.periodStart)).toEqual(["2026-03-10"]);
    expect(planPeriods({ joined: "2026-01-10", billingDay: null, lastEnd: "2026-04-09", horizon: "2026-03-12" })).toEqual([]);
  });
  it("stops at the day the student left: no period starts after it", () => {
    const p = planPeriods({ joined: "2026-01-10", billingDay: null, horizon: "2026-12-31", until: "2026-03-15" });
    expect(p.map((x) => x.periodStart)).toEqual(["2026-01-10", "2026-02-10", "2026-03-10"]);
    expect(planPeriods({ joined: "2026-01-10", billingDay: null, horizon: "2026-12-31", until: "2026-01-10" })).toHaveLength(1);
    expect(planPeriods({ joined: "2026-01-10", billingDay: null, horizon: "2026-01-09" })).toEqual([]);
  });
  it("a changed billing day only shapes the periods that are not generated yet", () => {
    const more = planPeriods({ joined: "2026-01-10", billingDay: 20, lastEnd: "2026-02-09", horizon: "2026-06-01" });
    expect(more.map((x) => x.periodStart)).toEqual(["2026-02-10", "2026-03-20", "2026-04-20", "2026-05-20"]);
  });
});

describe("allocation", () => {
  const inv = (id: string, due: string, amount: number) => ({ id, amount, dueDate: due, periodStart: due });
  const pay = (id: string, amount: number, t: number) => ({ id, amount, paidAt: t, seq: t });
  it("pays the oldest invoice first and supports partial payments", () => {
    const r = allocatePayments([pay("p1", 300, 1)], [inv("b", "2026-02-10", 450), inv("a", "2026-01-10", 450)]);
    expect(r.allocations).toEqual([{ paymentId: "p1", invoiceId: "a", amount: 300 }]);
    expect(r.paid.get("a")).toBe(300);
    expect(r.credit).toBe(0);
  });
  it("one payment can cover several months, the rest stays as credit", () => {
    const r = allocatePayments([pay("p1", 1500, 1)], [inv("a", "2026-01-10", 450), inv("b", "2026-02-10", 450), inv("c", "2026-03-10", 450)]);
    expect(r.paid.get("a")).toBe(450); expect(r.paid.get("c")).toBe(450);
    expect(r.credit).toBe(150);
  });
  it("credit is applied automatically when later invoices appear (recomputation)", () => {
    const early = allocatePayments([pay("p1", 900, 1)], [inv("a", "2026-01-10", 450)]);
    expect(early.credit).toBe(450);
    const later = allocatePayments([pay("p1", 900, 1)], [inv("a", "2026-01-10", 450), inv("b", "2026-02-10", 450)]);
    expect(later.credit).toBe(0);
    expect(later.paid.get("b")).toBe(450);
  });
  it("is deterministic and independent of input order; voiding = leaving the payment out", () => {
    const invs = [inv("a", "2026-01-10", 450), inv("b", "2026-02-10", 450)];
    const x = allocatePayments([pay("p1", 450, 1), pay("p2", 450, 2)], invs);
    const y = allocatePayments([pay("p2", 450, 2), pay("p1", 450, 1)], [...invs].reverse());
    expect(y.allocations).toEqual(x.allocations);
    const voided = allocatePayments([pay("p2", 450, 2)], invs);
    expect(voided.paid.get("a")).toBe(450); expect(voided.paid.get("b")).toBe(0);
  });
  it("an adjusted-down invoice returns the surplus to later invoices or credit", () => {
    const r = allocatePayments([pay("p1", 450, 1)], [inv("a", "2026-01-10", 300), inv("b", "2026-02-10", 450)]);
    expect(r.paid.get("a")).toBe(300); expect(r.paid.get("b")).toBe(150);
  });
  it("zero-amount invoices take nothing", () => {
    const r = allocatePayments([pay("p1", 100, 1)], [inv("a", "2026-01-10", 0)]);
    expect(r.allocations).toEqual([]); expect(r.credit).toBe(100);
  });
});

describe("invoice status", () => {
  const s = { graceDays: 3, dueSoonDays: 5 };
  const st = (amount: number, paid: number, due: string, today: string) => invoiceStatus({ amount, paid, dueDate: due }, today, s);
  it("PAID wins over everything", () => { expect(st(450, 450, "2026-01-10", "2026-06-01")).toBe("PAID"); expect(st(0, 0, "2026-01-10", "2026-06-01")).toBe("PAID"); });
  it("DUE_SOON within dueSoonDays before the due date, including the due day", () => {
    expect(st(450, 0, "2026-03-10", "2026-03-05")).toBe("DUE_SOON");
    expect(st(450, 0, "2026-03-10", "2026-03-04")).toBe("UNPAID");
    expect(st(450, 0, "2026-03-10", "2026-03-10")).toBe("DUE_SOON");
  });
  it("stays UNPAID through the grace days and is OVERDUE the day after", () => {
    expect(st(450, 0, "2026-03-10", "2026-03-13")).toBe("UNPAID");
    expect(st(450, 0, "2026-03-10", "2026-03-14")).toBe("OVERDUE");
  });
  it("PARTIAL until overdue, and still OVERDUE once past grace", () => {
    expect(st(450, 100, "2026-03-10", "2026-03-11")).toBe("PARTIAL");
    expect(st(450, 100, "2026-03-10", "2026-03-20")).toBe("OVERDUE");
  });
  it("respects custom settings", () => {
    expect(invoiceStatus({ amount: 450, paid: 0, dueDate: "2026-03-10" }, "2026-03-11", { graceDays: 0, dueSoonDays: 0 })).toBe("OVERDUE");
    expect(invoiceStatus({ amount: 450, paid: 0, dueDate: "2026-03-10" }, "2026-03-10", { graceDays: 0, dueSoonDays: 0 })).toBe("DUE_SOON");
  });
});

describe("money", () => {
  it("formats with narrow spaces and the currency per language", () => {
    expect(formatMoney(450000, "uz")).toBe("450 000 soʻm");
    expect(formatMoney(450000, "en")).toBe("450 000 UZS");
    expect(formatMoney(1234567, "ru")).toBe("1 234 567 сум");
    expect(formatMoney(0, "en", false)).toBe("0");
    expect(formatMoney(-25000, "en")).toBe("−25 000 UZS");
  });
  it("parses what people type", () => {
    expect(parseMoney("450 000")).toBe(450000); expect(parseMoney("450,000")).toBe(450000); expect(parseMoney("450000 so'm")).toBe(450000);
    expect(parseMoney("12.5")).toBeNull(); expect(parseMoney("450.000")).toBe(450000); // decimals are rejected: money is whole numbers
    expect(parseMoney("abc")).toBeNull(); expect(parseMoney("")).toBeNull();
  });
});

describe("billing day edge cases (29, 30, 31, month ends, leap years)", () => {
  it("joining on the 29th, 30th or 31st bills on the 28th", () => {
    for (const d of ["2026-01-29", "2026-01-30", "2026-01-31", "2026-03-31", "2026-08-30"]) expect(effectiveBillingDay(null, d), d).toBe(28);
    expect(periodEndFor("2026-01-29", 28)).toBe("2026-02-27");
    expect(periodEndFor("2026-01-31", 28)).toBe("2026-02-27");
    expect(periodEndFor("2026-03-31", 28)).toBe("2026-04-27");
  });
  it("a student who joined on the 31st gets contiguous periods starting on the 28th afterwards", () => {
    const p = planPeriods({ joined: "2026-01-31", billingDay: null, horizon: "2026-04-30" });
    expect(p.map((x) => x.periodStart)).toEqual(["2026-01-31", "2026-02-28", "2026-03-28", "2026-04-28"]);
    for (let i = 1; i < p.length; i++) expect(addDays(p[i - 1]!.periodEnd, 1)).toBe(p[i]!.periodStart);
  });
  it("February, leap years and the year change", () => {
    expect(periodEndFor("2027-02-01", 1)).toBe("2027-02-28"); // 28-day month: next period starts Mar 1
    expect(periodEndFor("2028-02-01", 1)).toBe("2028-02-29");
    expect(periodEndFor("2026-12-28", 28)).toBe("2027-01-27");
    const p = planPeriods({ joined: "2026-11-15", billingDay: null, horizon: "2027-02-20" });
    expect(p.map((x) => x.periodStart)).toEqual(["2026-11-15", "2026-12-15", "2027-01-15", "2027-02-15"]);
  });
  it("billing day 1..28 always yields a valid next period; 29+ from an admin is ignored", () => {
    for (let bd = 1; bd <= 28; bd++) for (const start of ["2026-01-01", "2026-02-14", "2026-12-31", "2028-02-29"]) {
      const end = periodEndFor(start, bd);
      expect(diffDays(start, end) + 1).toBeGreaterThanOrEqual(20);
      expect(diffDays(start, end) + 1).toBeLessThanOrEqual(51);
      expect(dayOfMonthOf(addDays(end, 1))).toBe(bd);
    }
    expect(effectiveBillingDay(31, "2026-05-10")).toBe(10);
  });
  it("joinedAt on the same day as leftAt still gets one invoice; leaving the day before gets none", () => {
    expect(planPeriods({ joined: "2026-05-10", billingDay: null, horizon: "2026-09-01", until: "2026-05-10" })).toHaveLength(1);
    expect(planPeriods({ joined: "2026-05-10", billingDay: null, horizon: "2026-09-01", until: "2026-05-09" })).toHaveLength(0);
  });
});
const dayOfMonthOf = (s: string) => Number(s.slice(8, 10));

describe("statuses around midnight in Tashkent (UTC+5)", () => {
  const st = (iso: string, due = "2026-03-10", paid = 0) => invoiceStatus({ amount: 450_000, paid, dueDate: due }, localDateKey(new Date(iso)), { graceDays: 3, dueSoonDays: 5 });
  it("the local day changes at 19:00 UTC", () => {
    expect(localDateKey(new Date("2026-03-13T18:59:59Z"))).toBe("2026-03-13");
    expect(localDateKey(new Date("2026-03-13T19:00:00Z"))).toBe("2026-03-14");
  });
  it("overdue starts on the first local midnight after due + grace", () => {
    expect(st("2026-03-13T18:59:59Z")).toBe("UNPAID"); // 13 Mar 23:59 local: still inside the grace
    expect(st("2026-03-13T19:00:00Z")).toBe("OVERDUE"); // 14 Mar 00:00 local
  });
  it("due soon starts dueSoonDays before the due date, by the local day", () => {
    expect(st("2026-03-04T18:59:59Z")).toBe("UNPAID"); // 4 Mar local
    expect(st("2026-03-04T19:00:00Z")).toBe("DUE_SOON"); // 5 Mar local = 5 days before
  });
  it("partial and fully paid never become overdue-free by time alone, paid always wins", () => {
    expect(st("2026-06-01T00:00:00Z", "2026-03-10", 100_000)).toBe("OVERDUE");
    expect(st("2026-06-01T00:00:00Z", "2026-03-10", 450_000)).toBe("PAID");
  });
});

describe("base status and allocation preview", () => {
  it("baseStatus is independent of dates", () => {
    expect(baseStatus(450, 0)).toBe("UNPAID"); expect(baseStatus(450, 1)).toBe("PARTIAL"); expect(baseStatus(450, 450)).toBe("PAID");
    expect(baseStatus(450, 600)).toBe("PAID"); expect(baseStatus(0, 0)).toBe("PAID");
  });
  it("previewAllocation: oldest first, partial, then credit", () => {
    const inv = [{ id: "b", dueDate: "2026-02-10", outstanding: 450 }, { id: "a", dueDate: "2026-01-10", outstanding: 200 }, { id: "c", dueDate: "2026-03-10", outstanding: 0 }];
    const r = previewAllocation(inv, 500);
    expect(r.parts).toEqual([{ invoiceId: "a", amount: 200, fully: true }, { invoiceId: "b", amount: 300, fully: false }]);
    expect(r.credit).toBe(0);
    expect(previewAllocation(inv, 1000).credit).toBe(350);
    expect(previewAllocation([], 100)).toEqual({ parts: [], credit: 100 });
    expect(previewAllocation(inv, 0).parts).toEqual([]);
  });
});
