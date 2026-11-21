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
  it("survives pasting or typing a full number after the auto-filled prefix", () => {
    expect(formatUzPhone("+998 +998 90 123 45 67")).toBe("+998 90 123 45 67");
    expect(formatUzPhone("+998 998901234567")).toBe("+998 90 123 45 67");
    expect(formatUzPhone("+998 +998 96 717 12 98")).toBe("+998 96 717 12 98");
  });
  it("keeps national numbers that begin with 99 8 intact while typing", () => {
    expect(formatUzPhone("+998 99 8")).toBe("+998 99 8");
    expect(formatUzPhone("+998 99 891 98 03")).toBe("+998 99 891 98 03");
    expect(formatUzPhone("998998919803")).toBe("+998 99 891 98 03");
  });
  it("ignores extra digits", () => expect(formatUzPhone("90123456789999")).toBe("+998 90 123 45 67"));
});
