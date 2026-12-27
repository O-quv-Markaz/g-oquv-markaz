import { describe, expect, it } from "vitest";
import { inputProblem, isDuplicateOf, monthOptions, receiptInputSchema, rejectReasonSchema } from "./receipt-core";

describe("receipt input rules", () => {
  const ok = { studentId: "s1", amount: 450000, paidOn: "2027-04-05", forMonth: "2027-04", note: "" };
  it("accepts a normal receipt and rejects bad amounts / dates / months", () => {
    expect(receiptInputSchema.safeParse(ok).success).toBe(true);
    expect(receiptInputSchema.safeParse({ ...ok, amount: 999 }).success).toBe(false);
    expect(receiptInputSchema.safeParse({ ...ok, amount: 450000.5 }).success).toBe(false);
    expect(receiptInputSchema.safeParse({ ...ok, amount: 200_000_000 }).success).toBe(false);
    expect(receiptInputSchema.safeParse({ ...ok, paidOn: "2027-02-30" }).success).toBe(false);
    expect(receiptInputSchema.safeParse({ ...ok, forMonth: "2027-13" }).success).toBe(false);
    expect(receiptInputSchema.safeParse({ ...ok, note: "x".repeat(301) }).success).toBe(false);
  });
  it("the date cannot be in the future or older than a year; the month must be near", () => {
    expect(inputProblem({ paidOn: "2027-04-06", forMonth: "2027-04" }, "2027-04-05")).toBe("futureDate");
    expect(inputProblem({ paidOn: "2026-04-04", forMonth: "2027-04" }, "2027-04-05")).toBe("tooOld");
    expect(inputProblem({ paidOn: "2027-04-05", forMonth: "2025-01" }, "2027-04-05")).toBe("badMonth");
    expect(inputProblem({ paidOn: "2027-04-05", forMonth: "2027-06" }, "2027-04-05")).toBeNull();
    expect(monthOptions("2027-04-05")[0]).toBe("2026-04"); expect(monthOptions("2027-04-05").at(-1)).toBe("2027-06");
  });
  it("the reject reason is 3-300 characters; the same upload twice is detected", () => {
    expect(rejectReasonSchema.safeParse("no").success).toBe(false);
    expect(rejectReasonSchema.safeParse("Summa mos kelmadi").success).toBe(true);
    expect(rejectReasonSchema.safeParse("x".repeat(301)).success).toBe(false);
    expect(isDuplicateOf({ amount: 5, paidOn: "d", size: 9 }, { amount: 5, paidOn: "d", size: 9 })).toBe(true);
    expect(isDuplicateOf({ amount: 5, paidOn: "d", size: 9 }, { amount: 6, paidOn: "d", size: 9 })).toBe(false);
  });
});
