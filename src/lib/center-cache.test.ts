import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const revalidateTag = vi.fn();
vi.mock("next/cache", () => ({ revalidateTag, unstable_cache: (fn: unknown) => fn }));
const file = path.join(os.tmpdir(), `center-cache-${process.pid}-${Date.now()}.db`);
process.env.DATABASE_URL = `file:${file}`;
let C: typeof import("./center-profile"), db: typeof import("./db")["db"], AT: typeof import("./attention");
let adminId = "", teacherId = "";

beforeAll(async () => {
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; C = await import("./center-profile"); AT = await import("./attention");
  adminId = (await db.user.create({ data: { role: "ADMIN", fullName: "A", nameSearch: "a", phone: "+998909990001", passwordHash: "x" } })).id;
  teacherId = (await db.user.create({ data: { role: "TEACHER", fullName: "T", nameSearch: "t", phone: "+998909990002", passwordHash: "x" } })).id;
});
afterAll(async () => { await db.$disconnect(); for (const x of ["", "-journal"]) fs.rmSync(file + x, { force: true }); });

describe("center profile cache", () => {
  it("saving the profile revalidates the 'center' tag so the landing page shows the new name", async () => {
    revalidateTag.mockClear();
    expect((await C.getCenterProfile()).name).toBeTruthy();
    const r = await C.saveCenterProfile(adminId, { name: "Renamed Center", tagline: "", phones: ["+998901234567"], email: "", address: "", workingHours: "", telegram: "", instagram: "", youtube: "", facebook: "", mapLink: "", mapLat: null, mapLng: null, aboutEn: "", aboutUz: "", aboutRu: "" });
    expect(r).toEqual({ ok: true });
    expect(revalidateTag).toHaveBeenCalledWith("center");
    expect((await C.getCenterProfile()).name).toBe("Renamed Center");
  });
  it("uploading and removing the logo revalidate too", async () => {
    const sharp = (await import("sharp")).default;
    const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#09c" } }).png().toBuffer();
    revalidateTag.mockClear();
    expect(await C.saveLogo(adminId, png)).toEqual({ ok: true });
    expect(revalidateTag).toHaveBeenCalledWith("center");
    revalidateTag.mockClear();
    await C.removeLogo(adminId);
    expect(revalidateTag).toHaveBeenCalledWith("center");
  });
});

describe("attention card: payroll statements waiting for approval", () => {
  it("counts DRAFT statements for the admin only", async () => {
    await db.payrollStatement.create({ data: { teacherId, periodMonth: "2027-03", status: "DRAFT" } });
    const admin = await AT.attentionItems({ id: adminId, role: "ADMIN" }, new Date("2027-04-05T08:00:00Z"));
    expect(admin.find((i) => i.key === "payrollApproval")).toMatchObject({ count: 1, href: "/admin/payroll" });
    const teacher = await AT.attentionItems({ id: teacherId, role: "TEACHER" }, new Date("2027-04-05T08:00:00Z"));
    expect(teacher.some((i) => i.key === "payrollApproval")).toBe(false);
  });
});
