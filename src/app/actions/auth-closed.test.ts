import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("next-auth", () => ({ AuthError: class extends Error {} }));
vi.mock("@/lib/auth", () => ({ auth: vi.fn(), signIn: vi.fn(), signOut: vi.fn() }));
const create = vi.fn();
vi.mock("@/lib/db", () => ({ db: { user: { create, createMany: vi.fn(), upsert: vi.fn(), findFirst: vi.fn() }, $transaction: vi.fn() } }));

describe("open sign-up is closed", () => {
  it("registerAction refuses every input and never touches the database", async () => {
    const { registerAction } = await import("./auth");
    const good = { fullName: "New Person", phone: "+998901234567", password: "Strong#Pass1", confirmPassword: "Strong#Pass1", role: "STUDENT", acceptTerms: true };
    for (const input of [good, { ...good, role: "ADMIN" }, {}, null]) {
      expect(await (registerAction as (i: unknown) => Promise<unknown>)(input)).toEqual({ ok: false, errors: { form: "registrationClosed" } });
    }
    expect(create).not.toHaveBeenCalled();
  });
});
