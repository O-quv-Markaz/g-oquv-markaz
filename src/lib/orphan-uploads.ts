import { promises as fs } from "node:fs";
import path from "node:path";

/**
 * Uploaded files that nothing refers to: homework files (`h/…`) and library files (`m/…`) older than N days that are not attached to any
 * assignment, submission, material, course or lesson. Listing never deletes; deletion is a separate, explicit call with the SAME list.
 */
export const ORPHAN_PREFIXES = ["h", "m"] as const;
export const ORPHAN_DAYS = 7;

export interface DbLike {
  assignmentAttachment: { findMany(a: { select: { storageKey: true } }): Promise<{ storageKey: string }[]> };
  submissionAttachment: { findMany(a: { select: { storageKey: true } }): Promise<{ storageKey: string }[]> };
  material: { findMany(a: { select: { storagePath: true; coverPath: true } }): Promise<{ storagePath: string | null; coverPath: string | null }[]>; findFirst(a: { where: { description: { contains: string } } }): Promise<unknown> };
  course: { findMany(a: { select: { coverPath: true } }): Promise<{ coverPath: string | null }[]>; findFirst(a: { where: { description: { contains: string } } }): Promise<unknown> };
  lesson: { findFirst(a: { where: { blocks: { contains: string } } }): Promise<unknown> };
}
export interface Orphan { key: string; size: number; modifiedAt: string }

async function* walk(dir: string): AsyncGenerator<string> {
  let entries: import("node:fs").Dirent[];
  try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

export async function findOrphans(root: string, db: DbLike, now: Date, days = ORPHAN_DAYS): Promise<Orphan[]> {
  const cutoff = now.getTime() - days * 86_400_000;
  const [a, s, m, c] = await Promise.all([
    db.assignmentAttachment.findMany({ select: { storageKey: true } }), db.submissionAttachment.findMany({ select: { storageKey: true } }),
    db.material.findMany({ select: { storagePath: true, coverPath: true } }), db.course.findMany({ select: { coverPath: true } }),
  ]);
  const used = new Set<string>([...a.map((x) => x.storageKey), ...s.map((x) => x.storageKey), ...m.flatMap((x) => [x.storagePath, x.coverPath]), ...c.map((x) => x.coverPath)].filter((x): x is string => !!x));
  const out: Orphan[] = [];
  for (const prefix of ORPHAN_PREFIXES) {
    for await (const file of walk(path.join(root, prefix))) {
      const key = path.relative(root, file).split(path.sep).join("/");
      const st = await fs.stat(file);
      if (st.mtimeMs > cutoff || used.has(key)) continue;
      // images pasted into lesson text / descriptions refer to the file by its URL
      const inText = (await db.lesson.findFirst({ where: { blocks: { contains: key } } })) || (await db.material.findFirst({ where: { description: { contains: key } } })) || (await db.course.findFirst({ where: { description: { contains: key } } }));
      if (inText) continue;
      out.push({ key, size: st.size, modifiedAt: st.mtime.toISOString() });
    }
  }
  return out.sort((x, y) => x.key.localeCompare(y.key));
}

/** Deletes exactly the files of a list made by findOrphans (re-checked: only keys under h/ or m/ inside the storage root). */
export async function deleteOrphans(root: string, list: Orphan[]): Promise<number> {
  let n = 0;
  for (const o of list) {
    const full = path.resolve(root, o.key);
    if (!full.startsWith(path.resolve(root) + path.sep) || !ORPHAN_PREFIXES.some((p) => o.key.startsWith(`${p}/`))) continue;
    try { await fs.unlink(full); n++; } catch { /* already gone */ }
  }
  return n;
}
