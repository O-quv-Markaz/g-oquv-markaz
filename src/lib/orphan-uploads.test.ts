import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteOrphans, findOrphans, type DbLike } from "./orphan-uploads";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "orphans-"));
const NOW = new Date("2026-12-30T12:00:00Z");
const put = (key: string, ageDays: number) => {
  const f = path.join(root, key);
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, "x");
  const t = new Date(NOW.getTime() - ageDays * 86_400_000); fs.utimesSync(f, t, t);
};
const db: DbLike = {
  assignmentAttachment: { findMany: async () => [{ storageKey: "h/t1/attached.pdf" }] },
  submissionAttachment: { findMany: async () => [{ storageKey: "h/s1/work.pdf" }] },
  material: { findMany: async () => [{ storagePath: "m/u1/book.pdf", coverPath: "m/u1/cover.webp" }], findFirst: async () => null },
  course: { findMany: async () => [{ coverPath: null }], findFirst: async () => null },
  lesson: { findFirst: async ({ where }) => (where.blocks.contains === "m/u1/in-lesson.webp" ? { id: "l" } : null) },
};
beforeAll(() => {
  put("h/t1/attached.pdf", 30); put("h/s1/work.pdf", 30); put("m/u1/book.pdf", 30); put("m/u1/cover.webp", 30);
  put("h/t1/orphan-old.pdf", 10); put("h/t1/orphan-new.pdf", 2); put("m/u1/orphan-old.webp", 8); put("m/u1/in-lesson.webp", 20);
  put("brand/logo.webp", 99); put("expenses/e1/receipt.pdf", 99); // other areas are never touched
});
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe("orphan uploads", () => {
  it("lists only old, unattached homework / library files; recent, attached, used-in-text and other areas stay out", async () => {
    const list = await findOrphans(root, db, NOW, 7);
    expect(list.map((o) => o.key)).toEqual(["h/t1/orphan-old.pdf", "m/u1/orphan-old.webp"]);
  });
  it("listing deletes nothing; deleting removes exactly the listed files", async () => {
    const list = await findOrphans(root, db, NOW, 7);
    expect(fs.existsSync(path.join(root, "h/t1/orphan-old.pdf"))).toBe(true);
    expect(await deleteOrphans(root, list)).toBe(2);
    expect(fs.existsSync(path.join(root, "h/t1/orphan-old.pdf"))).toBe(false);
    for (const k of ["h/t1/attached.pdf", "h/t1/orphan-new.pdf", "m/u1/in-lesson.webp", "brand/logo.webp", "expenses/e1/receipt.pdf"]) expect(fs.existsSync(path.join(root, k)), k).toBe(true);
    expect(await findOrphans(root, db, NOW, 7)).toEqual([]);
  });
  it("refuses keys outside h/ and m/ or outside the root", async () => {
    expect(await deleteOrphans(root, [{ key: "brand/logo.webp", size: 1, modifiedAt: "" }, { key: "h/../../etc/passwd", size: 1, modifiedAt: "" }])).toBe(0);
    expect(fs.existsSync(path.join(root, "brand/logo.webp"))).toBe(true);
  });
});
