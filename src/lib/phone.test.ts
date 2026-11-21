import { describe, expect, it } from "vitest";
import { formatUzPhone, normalizeUzPhone } from "./phone";

describe("normalizeUzPhone", () => {
  it.each([
    ["+998 90 123 45 67", "+998901234567"],
    ["998901234567", "+998901234567"],
    ["90 123 45 67", "+998901234567"],
    ["901234567", "+998901234567"],
    ["0901234567", "+998901234567"],
    ["+998(93)123-45-67", "+998931234567"],
  ])("normalizes %s", (input, out) => expect(normalizeUzPhone(input)).toBe(out));

  it.each(["", "abc", "+998 12 345 67", "+7 900 123 45 67", "12345678", "+998 10 123 45 67", "+998 90 123 45 678"])(
    "rejects %s",
    (input) => expect(normalizeUzPhone(input)).toBeNull(),
  );
});

describe("formatUzPhone", () => {
  it("builds the mask progressively", () => {
    expect(formatUzPhone("9")).toBe("+998 9");
    expect(formatUzPhone("90123")).toBe("+998 90 123");
    expect(formatUzPhone("901234567")).toBe("+998 90 123 45 67");
    expect(formatUzPhone("+998901234567")).toBe("+998 90 123 45 67");
  });
  it("ignores extra digits", () => expect(formatUzPhone("90123456789999")).toBe("+998 90 123 45 67"));
});
