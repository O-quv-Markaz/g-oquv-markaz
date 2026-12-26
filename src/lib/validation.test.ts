import { describe, expect, it } from "vitest";
import { changePasswordSchema, isMinor, loginSchema, profileSchema, registerSchema } from "./validation";

const valid = {
  fullName: "Madina Karimova",
  phone: "+998 90 123 45 67",
  email: "",
  password: "longenough1",
  confirmPassword: "longenough1",
  dateOfBirth: "2008-05-01",
  gender: "",
  region: "jizzakh",
  district: "Baxmal",
  guardianPhone: "",
};

// first issue per field wins, same as fieldErrors() used by the forms
const issues = (r: { success: boolean; error?: { issues: { path: PropertyKey[]; message: string }[] } }) => {
  const out: Record<string, string> = {};
  for (const i of r.error?.issues ?? []) out[i.path.join(".")] ||= i.message;
  return out;
};

describe("registerSchema", () => {
  it("accepts a student without email and normalizes the phone", () => {
    const r = registerSchema.safeParse(valid);
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.phone).toBe("+998901234567");
      expect(r.data.email).toBeNull();
      expect(r.data.guardianPhone).toBeNull();
    }
  });
  it("lowercases a provided email", () => {
    const r = registerSchema.safeParse({ ...valid, email: "Madina@Example.COM" });
    expect(r.success && r.data.email).toBe("madina@example.com");
  });
  it("rejects bad input with translatable keys", () => {
    const r = registerSchema.safeParse({ ...valid, phone: "123", password: "short", confirmPassword: "other", email: "nope", dateOfBirth: "" });
    expect(issues(r)).toMatchObject({ phone: "phoneInvalid", password: "passwordShort", email: "emailInvalid", dateOfBirth: "dobRequired" });
  });
  it("requires matching passwords", () => {
    expect(issues(registerSchema.safeParse({ ...valid, confirmPassword: "different1" }))).toMatchObject({ confirmPassword: "passwordMismatch" });
  });
  it("validates an optional guardian phone", () => {
    expect(issues(registerSchema.safeParse({ ...valid, guardianPhone: "12" }))).toMatchObject({ guardianPhone: "phoneInvalid" });
    const ok = registerSchema.safeParse({ ...valid, guardianPhone: "91 111 22 33" });
    expect(ok.success && ok.data.guardianPhone).toBe("+998911112233");
  });
  it("rejects unknown regions and impossible birth dates", () => {
    expect(registerSchema.safeParse({ ...valid, region: "mars" }).success).toBe(false);
    expect(issues(registerSchema.safeParse({ ...valid, dateOfBirth: "1800-01-01" })).dateOfBirth).toBe("dobInvalid");
  });
  it("never accepts a role from the client (strips unknown keys)", () => {
    const r = registerSchema.safeParse({ ...valid, role: "ADMIN" });
    expect(r.success && "role" in r.data).toBe(false);
  });
});

describe("loginSchema", () => {
  it("accepts a phone identifier", () => {
    const r = loginSchema.safeParse({ identifier: "90 123 45 67", password: "x" });
    expect(r.success && r.data.identifier).toEqual({ kind: "phone", value: "+998901234567" });
  });
  it("accepts an email identifier", () => {
    const r = loginSchema.safeParse({ identifier: " A@B.uz ", password: "x", remember: true });
    expect(r.success && r.data.identifier).toEqual({ kind: "email", value: "a@b.uz" });
  });
  it("rejects garbage and empty passwords", () => {
    expect(issues(loginSchema.safeParse({ identifier: "hello", password: "" }))).toMatchObject({ identifier: "identifierInvalid", password: "passwordRequired" });
    expect(issues(loginSchema.safeParse({ identifier: "a@@b", password: "x" })).identifier).toBe("identifierInvalid");
  });
});

describe("changePasswordSchema / profileSchema / isMinor", () => {
  it("requires a different new password", () => {
    expect(issues(changePasswordSchema.safeParse({ currentPassword: "abcdefgh1", newPassword: "abcdefgh1", confirmPassword: "abcdefgh1" })).newPassword).toBe("passwordSame");
  });
  it("limits interests", () => {
    const base = { fullName: "Ali Valiyev", phone: "901234567", dateOfBirth: "2000-01-01", region: "jizzakh", district: "Baxmal", preferredLocale: "en", preferredTheme: "dark" };
    expect(profileSchema.safeParse({ ...base, interests: Array.from({ length: 11 }, (_, i) => `i${i}`) }).success).toBe(false);
    expect(profileSchema.safeParse({ ...base, interests: ["music"] }).success).toBe(true);
  });
  it("detects minors", () => {
    const y = new Date().getFullYear();
    expect(isMinor(`${y - 10}-01-01`)).toBe(true);
    expect(isMinor(`${y - 30}-01-01`)).toBe(false);
    expect(isMinor("")).toBe(false);
  });
});
