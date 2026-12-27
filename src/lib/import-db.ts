import "server-only";
import bcrypt from "bcryptjs";
import { audit } from "./audit";
import { db } from "./db";
import { IMPORT_LIMITS, summarize, validateRows, type ImportContext, type ImportSummary, type OverCapacity, type RowResult } from "./import-core";
import { readImportFile, type ReadError, type ReadOk } from "./import-sheet";
import { getNow } from "./now";
import { addParent } from "./parent-db";
import { can } from "./permissions";
import { normalizeSearch } from "./search";
import type { CurrentUser } from "./session";
import { generateTempPassword } from "./temp-password";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type ImportErr = { ok: false; code: ReadError | "forbidden"; missing?: string[] };
const HASH_COST = 10; // bcrypt cost for bulk imports (hundreds of accounts); the cost is stored in each hash, logins are unaffected

/** What the validation needs from the database: every non-archived-or-archived group with its free places, and every phone that is already in use. */
export async function loadImportContext(now: Date): Promise<ImportContext> {
  const [groups, users] = await Promise.all([
    db.group.findMany({ select: { id: true, name: true, status: true, capacity: true, monthlyFee: true, _count: { select: { enrollments: { where: { status: "ACTIVE" } } } } } }),
    db.user.findMany({ select: { phone: true, role: true } }),
  ]);
  return {
    now,
    groups: groups.map((g) => ({ id: g.id, name: g.name, status: g.status, capacity: g.capacity, monthlyFee: g.monthlyFee, active: g._count.enrollments })),
    phones: new Map(users.map((u) => [u.phone, u.role] as const)),
  };
}

export interface PreviewRow { rowNo: number; status: RowResult["status"]; errors: string[]; warnings: string[]; name: string; phone: string; group: string | null; parent: string | null; fee: number | null }
export interface Preview {
  fileName: string; kind: "xlsx" | "csv"; unknownColumns: string[]; samples: number; summary: ImportSummary; overCapacity: OverCapacity[]; rows: PreviewRow[];
}
const toPreviewRow = (r: RowResult): PreviewRow => ({
  rowNo: r.rowNo, status: r.status, errors: r.errors, warnings: r.warnings, name: r.name, phone: r.phone,
  group: r.data?.groupName ?? null, parent: r.data?.parent ? r.data.parent.phone : null, fee: r.data && r.data.fee !== null && r.data.fee !== r.data.groupFee ? r.data.fee : null,
});

async function readAndValidate(user: U, fileName: string, bytes: Uint8Array) {
  if (!can(user, "import:students")) return { err: { ok: false, code: "forbidden" } as ImportErr };
  const file = await readImportFile(fileName, bytes);
  if (!file.ok) return { err: { ok: false, code: file.code, missing: file.missing } as ImportErr };
  const now = getNow();
  const ctx = await loadImportContext(now);
  return { file, ...validateRows(file.rows, ctx), ctx };
}

/** Step 1: reads and checks the file, changes NOTHING. */
export async function previewImport(user: U, fileName: string, bytes: Uint8Array): Promise<{ ok: true; preview: Preview } | ImportErr> {
  const r = await readAndValidate(user, fileName, bytes);
  if ("err" in r && r.err) return r.err;
  const { file, results, overCapacity } = r as { file: ReadOk; results: RowResult[]; overCapacity: OverCapacity[] };
  return { ok: true, preview: { fileName, kind: file.kind, unknownColumns: file.headers.unknown, samples: file.samples, summary: summarize(results), overCapacity, rows: results.map(toPreviewRow) } };
}

/** The not-imported rows (errors and duplicates) in the original columns with the reasons, for the "fix and upload again" file. */
export async function notImportedRows(user: U, fileName: string, bytes: Uint8Array) {
  const r = await readAndValidate(user, fileName, bytes);
  if ("err" in r && r.err) return r.err;
  const { file, results } = r as { file: ReadOk; results: RowResult[] };
  return { ok: true as const, headerRow: file.headerRow, rows: results.filter((x) => x.status !== "READY"), file };
}

export interface ImportedStudent { name: string; phone: string; group: string; password: string; parentName: string; parentPhone: string; parentPassword: string; warnings: string[] }
export interface ImportOutcome {
  ok: true; batchId: string; summary: ImportSummary; created: number; skipped: number; parentsCreated: number; parentsLinked: number; overCapacity: OverCapacity[];
  /** one-time passwords: returned to the caller ONCE and never stored */
  students: ImportedStudent[];
}

/**
 * Step 2: imports the READY rows. The file is read and checked again here (never trust what the preview showed). Every row is written on its own:
 * a failure in one row never rolls back the others. History (counts and per-row outcome) and an audit entry are saved; passwords are only returned.
 */
export async function runImport(user: U, fileName: string, bytes: Uint8Array): Promise<ImportOutcome | ImportErr> {
  const r = await readAndValidate(user, fileName, bytes);
  if ("err" in r && r.err) return r.err;
  const { file, results } = r as { file: ReadOk; results: RowResult[]; ctx: ImportContext };
  const ctx = (r as { ctx: ImportContext }).ctx;
  const batch = await db.importBatch.create({ data: { fileName: fileName.slice(0, 120), createdById: user.id, totalRows: results.length } });
  const active = new Map(ctx.groups.map((g) => [g.id, g.active] as const));
  const over = new Map<string, OverCapacity>();
  const out: ImportedStudent[] = [];
  const outcome: { rowNo: number; status: string; code: string | null; warnings: string[]; name: string; phone: string; studentId: string | null }[] = [];
  let parentsCreated = 0, parentsLinked = 0;

  for (const row of results) {
    const base = { rowNo: row.rowNo, name: row.name, phone: row.phone };
    if (row.status !== "READY" || !row.data) { outcome.push({ ...base, status: row.status, code: row.errors[0] ?? null, warnings: row.warnings, studentId: null }); continue; }
    const d = row.data;
    const warnings = row.warnings.filter((w) => w !== "overCapacity");
    const password = generateTempPassword();
    try {
      const student = await db.$transaction(async (tx) => {
        const u = await tx.user.create({
          data: {
            role: "STUDENT", fullName: d.fullName, nameSearch: normalizeSearch(d.fullName), phone: d.phone, dateOfBirth: d.dob ? new Date(`${d.dob}T00:00:00Z`) : null,
            gender: d.gender, guardianPhone: d.parent?.phone ?? null, adminNote: d.note, passwordHash: await bcrypt.hash(password, HASH_COST), mustChangePassword: true,
          },
        });
        await audit({ actorId: user.id, action: "student.create", entityType: "User", entityId: u.id, metadata: { import: batch.id, row: row.rowNo } }, tx);
        if (d.groupId) {
          const e = await tx.enrollment.create({ data: { studentId: u.id, groupId: d.groupId, monthlyFeeOverride: d.fee !== null && d.fee !== d.groupFee ? d.fee : null, note: d.note } });
          await audit({ actorId: user.id, action: "enrollment.create", entityType: "Enrollment", entityId: e.id, metadata: { groupId: d.groupId, studentId: u.id, import: batch.id } }, tx);
        }
        return u;
      });
      if (d.groupId) {
        const g = ctx.groups.find((x) => x.id === d.groupId)!;
        const n = (active.get(g.id) ?? 0) + 1;
        active.set(g.id, n);
        if (n > g.capacity) { warnings.push("overCapacity"); over.set(g.id, { groupId: g.id, name: g.name, capacity: g.capacity, active: g.active, adding: n - g.active }); }
      }
      let parentPassword = "";
      if (d.parent) {
        const pr = await addParent(user, student.id, { fullName: d.parent.name || "—", phone: d.parent.phone, relation: d.parent.relation }, { cost: HASH_COST }).catch(() => null);
        if (pr?.ok) { if (pr.created) { parentsCreated++; parentPassword = pr.tempPassword ?? ""; } else parentsLinked++; }
        else warnings.push("parentNotLinked");
      }
      outcome.push({ ...base, status: "CREATED", code: null, warnings, studentId: student.id });
      out.push({ name: d.fullName, phone: d.phone, group: d.groupName ?? "", password, parentName: d.parent?.name ?? "", parentPhone: d.parent?.phone ?? "", parentPassword, warnings });
    } catch {
      // e.g. the phone was taken by someone else a moment ago: this row is skipped, the others go on
      outcome.push({ ...base, status: "ERROR", code: "phoneTaken", warnings: [], studentId: null });
    }
  }

  const created = outcome.filter((o) => o.status === "CREATED").length;
  const errorRows = outcome.filter((o) => o.status === "ERROR").length, duplicateRows = outcome.filter((o) => o.status === "DUPLICATE").length;
  const warningRows = outcome.filter((o) => o.status === "CREATED" && o.warnings.length).length;
  await db.importRow.createMany({ data: outcome.map((o) => ({ batchId: batch.id, rowNo: o.rowNo, status: o.status, code: o.code, warnings: o.warnings.join(","), name: o.name.slice(0, 100), phone: o.phone, studentId: o.studentId })) });
  await db.importBatch.update({ where: { id: batch.id }, data: { created, skipped: errorRows + duplicateRows, errorRows, duplicateRows, warningRows, parentsCreated, parentsLinked, overCapacityGroups: over.size } });
  await audit({ actorId: user.id, action: "import.students", entityType: "ImportBatch", entityId: batch.id, metadata: { fileName: fileName.slice(0, 120), total: results.length, created, skipped: errorRows + duplicateRows, parentsCreated, parentsLinked, overCapacityGroups: over.size } });
  void file;
  return { ok: true, batchId: batch.id, summary: { ...summarize(results), ready: created }, created, skipped: errorRows + duplicateRows, parentsCreated, parentsLinked, overCapacity: [...over.values()], students: out };
}

// ------------------------------------------------------------------------------------------------ history
export interface BatchRow { id: string; fileName: string; createdAt: string; by: string | null; totalRows: number; created: number; skipped: number; errorRows: number; duplicateRows: number; warningRows: number; parentsCreated: number; parentsLinked: number; overCapacityGroups: number }
export async function listBatches(user: U, take = 30): Promise<BatchRow[] | null> {
  if (!can(user, "import:students")) return null;
  const rows = await db.importBatch.findMany({ orderBy: { createdAt: "desc" }, take, include: { createdBy: { select: { fullName: true } } } });
  return rows.map((b) => ({ id: b.id, fileName: b.fileName, createdAt: b.createdAt.toISOString(), by: b.createdBy?.fullName ?? null, totalRows: b.totalRows, created: b.created, skipped: b.skipped, errorRows: b.errorRows, duplicateRows: b.duplicateRows, warningRows: b.warningRows, parentsCreated: b.parentsCreated, parentsLinked: b.parentsLinked, overCapacityGroups: b.overCapacityGroups }));
}
export async function getBatch(user: U, id: string) {
  if (!can(user, "import:students")) return null;
  const b = await db.importBatch.findUnique({ where: { id }, include: { createdBy: { select: { fullName: true } }, rows: { orderBy: { rowNo: "asc" } } } });
  return b ? { ...b, createdAt: b.createdAt.toISOString(), by: b.createdBy?.fullName ?? null } : null;
}
export { IMPORT_LIMITS };
