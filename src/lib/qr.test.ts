import { beforeAll, describe, expect, it } from "vitest";
import { createToken, rotationStep, secondsToNextStep, verifyToken, type QrConfig } from "./qr";

beforeAll(() => { process.env.QR_SECRET = "test-secret-with-enough-length-1234"; });

const S = (version = 1): QrConfig => ({ mode: "STATIC", version, rotationSeconds: 30 });
const R = (rotationSeconds = 30): QrConfig => ({ mode: "ROTATING", version: 1, rotationSeconds });
const T0 = Date.UTC(2026, 10, 23, 5, 0, 0); // a multiple of 30s

describe("STATIC tokens", () => {
  it("are valid for the current version at any time", () => {
    const t = createToken(S(3), T0);
    expect(t).toMatch(/^s3\.[A-Za-z0-9_-]{22}$/);
    expect(verifyToken(t, S(3), T0)).toEqual({ ok: true });
    expect(verifyToken(t, S(3), T0 + 365 * 86400_000)).toEqual({ ok: true });
  });
  it("contain no personal data and are stable", () => {
    expect(createToken(S(1), T0)).toBe(createToken(S(1), T0 + 10_000));
  });
  it("stop working after the QR is regenerated (version + 1)", () => {
    const old = createToken(S(1), T0);
    expect(verifyToken(old, S(2), T0)).toEqual({ ok: false, reason: "revoked" });
    expect(verifyToken(createToken(S(2), T0), S(2), T0)).toEqual({ ok: true });
  });
  it("reject tampered tokens", () => {
    const t = createToken(S(1), T0);
    const flipped = t.slice(0, -1) + (t.endsWith("A") ? "B" : "A");
    expect(verifyToken(flipped, S(1), T0)).toEqual({ ok: false, reason: "invalid" });
    expect(verifyToken(t.replace("s1.", "s2."), S(2), T0)).toEqual({ ok: false, reason: "invalid" }); // version swapped, MAC no longer fits
  });
  it("reject malformed input", () => {
    for (const bad of ["", "abc", "s1", "s1.short", "x1.AAAAAAAAAAAAAAAAAAAAAA", "s.AAAAAAAAAAAAAAAAAAAAAA", "s1.AAAAAAAAAAAAAAAAAAAAAA!", undefined as unknown as string]) {
      expect(verifyToken(bad, S(1), T0)).toEqual({ ok: false, reason: "malformed" });
    }
  });
  it("a different secret produces different tokens", () => {
    const t = createToken(S(1), T0);
    process.env.QR_SECRET = "another-secret-with-enough-length-99";
    expect(verifyToken(t, S(1), T0)).toEqual({ ok: false, reason: "invalid" });
    process.env.QR_SECRET = "test-secret-with-enough-length-1234";
  });
});

describe("ROTATING tokens", () => {
  it("are valid in the step they were created", () => {
    const t = createToken(R(), T0 + 7_000);
    expect(t).toMatch(/^r\d+\./);
    expect(verifyToken(t, R(), T0 + 7_000)).toEqual({ ok: true });
  });
  it("accept the current step and the 2 previous steps, nothing older", () => {
    const t = createToken(R(), T0);                       // step n
    expect(verifyToken(t, R(), T0 + 29_999)).toEqual({ ok: true });       // still step n
    expect(verifyToken(t, R(), T0 + 30_000)).toEqual({ ok: true });       // n+1
    expect(verifyToken(t, R(), T0 + 60_000)).toEqual({ ok: true });       // n+2
    expect(verifyToken(t, R(), T0 + 89_999)).toEqual({ ok: true });       // still n+2
    expect(verifyToken(t, R(), T0 + 90_000)).toEqual({ ok: false, reason: "expired" }); // n+3
    expect(verifyToken(t, R(), T0 + 3600_000)).toEqual({ ok: false, reason: "expired" });
  });
  it("step boundaries: the second before and after a boundary", () => {
    expect(rotationStep(T0 - 1, 30)).toBe(rotationStep(T0, 30) - 1);
    const before = createToken(R(), T0 - 1);
    expect(verifyToken(before, R(), T0)).toEqual({ ok: true });
  });
  it("reject tokens from the future and tampered ones", () => {
    const future = createToken(R(), T0 + 120_000);
    expect(verifyToken(future, R(), T0)).toEqual({ ok: false, reason: "invalid" });
    const t = createToken(R(), T0);
    expect(verifyToken(t.slice(0, -1) + (t.endsWith("A") ? "B" : "A"), R(), T0)).toEqual({ ok: false, reason: "invalid" });
  });
  it("tokens from another rotation length are not valid", () => {
    expect(verifyToken(createToken(R(30), T0), R(60), T0)).toEqual({ ok: false, reason: "invalid" });
  });
  it("a replayed (old) screenshot of the QR fails", () => {
    const screenshot = createToken(R(), T0);
    expect(verifyToken(screenshot, R(), T0 + 10 * 60_000)).toEqual({ ok: false, reason: "expired" });
  });
});

describe("mode changes", () => {
  it("static codes die when switching to rotating, rotating codes die when switching to static", () => {
    expect(verifyToken(createToken(S(1), T0), R(), T0)).toEqual({ ok: false, reason: "revoked" });
    expect(verifyToken(createToken(R(), T0), S(1), T0)).toEqual({ ok: false, reason: "revoked" });
  });
  it("counts down to the next step", () => {
    expect(secondsToNextStep(T0, 30)).toBe(30);
    expect(secondsToNextStep(T0 + 12_500, 30)).toBeCloseTo(17.5, 1);
  });
});

describe("secret handling", () => {
  it("refuses to work without a strong QR_SECRET", () => {
    const keep = process.env.QR_SECRET;
    delete process.env.QR_SECRET;
    expect(() => createToken(S(1), T0)).toThrow(/QR_SECRET/);
    process.env.QR_SECRET = "short";
    expect(() => createToken(S(1), T0)).toThrow(/QR_SECRET/);
    process.env.QR_SECRET = keep;
  });
});
