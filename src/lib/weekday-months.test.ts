import { describe, expect, it } from "vitest";
import { dayMedium, monthLong } from "./weekday";

describe("month and day names (explicit tables, no Intl)", () => {
  it("long month names per language, capitalised or mid-sentence", () => {
    expect(monthLong("en", "2026-03")).toBe("March 2026");
    expect(monthLong("uz", "2026-10")).toBe("Oktyabr 2026");
    expect(monthLong("uz", "2026-10", true)).toBe("oktyabr 2026");
    expect(monthLong("ru", "2027-01")).toBe("Январь 2027");
  });
  it("medium day", () => { expect(dayMedium("en", "2026-03-09")).toBe("9 Mar 2026"); expect(dayMedium("uz", "2026-11-22")).toBe("22 noy 2026"); });
});
