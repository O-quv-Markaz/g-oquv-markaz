import { describe, expect, it } from "vitest";
import { BOT_TEXTS, MAX_ATTEMPTS, botText, contactMatches, dueSoonNow, hashCode, hashToken, inQuietHours, lowAttendanceReason, newCode, newToken, overdueStep, quietEndsAt, safeEqual, secretState, sessionPredatesPasswordChange, weekKey } from "./telegram-core";

describe("contact verification", () => {
  const ok = { contactUserId: 111, fromId: 111, contactPhone: "998901234567", expectedPhone: "+998901234567" };
  it("accepts the sender's own contact with the registered number (with or without +, spaces)", () => {
    expect(contactMatches(ok)).toBe(true);
    expect(contactMatches({ ...ok, contactPhone: "+998 90 123 45 67" })).toBe(true);
  });
  it("rejects a contact that belongs to somebody else (user_id differs from the sender)", () => expect(contactMatches({ ...ok, contactUserId: 222 })).toBe(false));
  it("rejects a contact card without user_id (typed / forwarded by hand)", () => expect(contactMatches({ ...ok, contactUserId: undefined })).toBe(false));
  it("rejects another phone number", () => expect(contactMatches({ ...ok, contactPhone: "998901234568" })).toBe(false));
  it("rejects when the account has no expected number or the number is garbage", () => { expect(contactMatches({ ...ok, expectedPhone: null })).toBe(false); expect(contactMatches({ ...ok, contactPhone: "abc" })).toBe(false); });
});
describe("tokens and codes", () => {
  const now = new Date("2027-04-05T08:00:00Z"), later = (m: number) => new Date(now.getTime() + m * 60_000);
  it("tokens are random, URL-safe, short enough for /start and only their hash is comparable", () => {
    const a = newToken(), b = newToken(); expect(a).not.toBe(b); expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/); expect(hashToken(a)).not.toContain(a); expect(hashToken(a)).toBe(hashToken(a));
  });
  it("codes are 6 digits and salted by user", () => { expect(newCode()).toMatch(/^\d{6}$/); expect(hashCode("123456", "u1")).not.toBe(hashCode("123456", "u2")); expect(safeEqual(hashCode("123456", "u1"), hashCode("123456", "u1"))).toBe(true); expect(safeEqual("a", "ab")).toBe(false); });
  it("state: ok, expired, used, locked after 5 attempts", () => {
    expect(secretState({ expiresAt: later(15), usedAt: null, attempts: 0 }, now)).toBe("ok");
    expect(secretState({ expiresAt: later(-1), usedAt: null, attempts: 0 }, now)).toBe("expired");
    expect(secretState({ expiresAt: later(15), usedAt: now, attempts: 0 }, now)).toBe("used");
    expect(secretState({ expiresAt: later(15), usedAt: null, attempts: MAX_ATTEMPTS }, now)).toBe("locked");
  });
});
describe("quiet hours (Tashkent, UTC+5)", () => {
  const at = (hhmmUtc: string) => new Date(`2027-04-05T${hhmmUtc}:00Z`);
  it("21:00-08:00 spans midnight", () => {
    expect(inQuietHours(at("16:00"), "21:00", "08:00")).toBe(true); // 21:00 local
    expect(inQuietHours(at("15:59"), "21:00", "08:00")).toBe(false);
    expect(inQuietHours(at("22:00"), "21:00", "08:00")).toBe(true); // 03:00 local
    expect(inQuietHours(at("02:59"), "21:00", "08:00")).toBe(true); // 07:59 local
    expect(inQuietHours(at("03:00"), "21:00", "08:00")).toBe(false); // 08:00 local
    expect(inQuietHours(at("08:00"), "21:00", "21:00")).toBe(false);
  });
  it("a message held in quiet hours is released at the end of the period", () => {
    expect(quietEndsAt(at("17:00"), "21:00", "08:00").toISOString()).toBe("2027-04-06T03:00:00.000Z"); // 22:00 local -> 08:00 next day
    expect(quietEndsAt(at("22:30"), "21:00", "08:00").toISOString()).toBe("2027-04-06T03:00:00.000Z"); // 03:30 local -> 08:00 same local day (UTC next day)
    expect(quietEndsAt(at("08:00"), "21:00", "08:00").toISOString()).toBe(at("08:00").toISOString());
  });
});
describe("payment reminder schedule", () => {
  it("due soon: exactly N days before", () => { expect(dueSoonNow("2027-04-08", "2027-04-05", 3)).toBe(true); expect(dueSoonNow("2027-04-08", "2027-04-06", 3)).toBe(false); expect(dueSoonNow("2027-04-08", "2027-04-05", 4)).toBe(false); });
  it("overdue: nothing during the grace period, then every X days up to Y times", () => {
    const f = (today: string) => overdueStep("2027-04-01", 3, today, 3, 3);
    expect(f("2027-04-04")).toBe(0); // due + grace = 04-04: not late yet
    expect(f("2027-04-05")).toBe(1); // first reminder the day after grace
    expect(f("2027-04-07")).toBe(1); expect(f("2027-04-08")).toBe(2); expect(f("2027-04-11")).toBe(3);
    expect(f("2027-06-01")).toBe(3); // never more than Y
  });
});
describe("low attendance and the weekly key", () => {
  const rule = { rateBelow: 70, windowDays: 30, absentRun: 3 };
  it("by rate, by streak, or none", () => {
    expect(lowAttendanceReason(60, 0, 10, rule)).toBe("rate"); expect(lowAttendanceReason(70, 0, 10, rule)).toBeNull(); expect(lowAttendanceReason(90, 3, 20, rule)).toBe("streak");
    expect(lowAttendanceReason(0, 0, 2, rule)).toBeNull(); // too few lessons to judge by rate
    expect(lowAttendanceReason(null, 0, 0, rule)).toBeNull(); expect(lowAttendanceReason(90, 5, 20, { ...rule, absentRun: 0 })).toBeNull();
  });
  it("weeks start on Monday", () => { expect(weekKey("2027-04-05")).toBe("2027-04-05"); expect(weekKey("2027-04-11")).toBe("2027-04-05"); expect(weekKey("2027-04-12")).toBe("2027-04-12"); });
});
describe("misc", () => {
  it("every bot text exists in all three languages", () => { for (const k of Object.keys(BOT_TEXTS) as (keyof typeof BOT_TEXTS)[]) for (const l of ["en", "uz", "ru"] as const) expect(BOT_TEXTS[k][l].length, `${k}/${l}`).toBeGreaterThan(3); });
  it("placeholders are filled", () => expect(botText("resetCode", "uz", { code: "123456" })).toContain("123456"));
  it("a session older than the password change is rejected", () => {
    const changed = new Date("2027-04-05T08:00:00Z"), sec = Math.floor(changed.getTime() / 1000);
    expect(sessionPredatesPasswordChange(sec - 60, changed)).toBe(true); expect(sessionPredatesPasswordChange(sec + 1, changed)).toBe(false); expect(sessionPredatesPasswordChange(0, null)).toBe(false);
  });
});
