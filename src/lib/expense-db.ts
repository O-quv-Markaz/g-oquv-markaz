import "server-only";
import { audit } from "./audit";
import { db } from "./db";
import { sniffImage } from "./images";
import { can } from "./permissions";
import { EXPENSE_METHODS, validateExpense } from "./payroll-core";
import { sanitizeText } from "./center-core";
import { storage } from "./storage";
import type { CurrentUser } from "./session";
import { randomUUID } from "node:crypto";

type U = Pick<CurrentUser, "id" | "role"> & { status?: string };
export type ExpErr = { ok: false; code: "forbidden" | "notFound" | "invalid" | "amountInvalid" | "dateInvalid" | "dateFuture" | "methodInvalid" | "categoryRequired" | "categoryInvalid" | "reasonRequired" | "alreadyVoided" | "systemCategory" | "payrollLinked" | "nameRequired" | "nameTaken" | "badFile" | "tooLarge" };
export const SYSTEM_CATEGORY_KEY = "salaries";
export const ATTACH_MAX = 5 * 1024 * 1024;
const KEY_RE = /^expenses\/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$/;
const admin = (u: U) => can(u, "expense:manage");
const clean = (s: string | undefined, n: number) => sanitizeText(s ?? "").slice(0, n);

// ---------------------------------------------------------------- categories
export async function listCategories(includeInactive = true) {
  return db.expenseCategory.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { id: true, key: true, name: true, isDefault: true, isActive: true, _count: { select: { expenses: true } } } });
}
export async function createCategory(u: U, name: string): Promise<{ ok: true; id: string } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const n = clean(name, 60);
  if (n.length < 2) return { ok: false, code: "nameRequired" };
  if (await db.expenseCategory.findFirst({ where: { name: n } })) return { ok: false, code: "nameTaken" };
  const c = await db.expenseCategory.create({ data: { name: n } });
  await audit({ actorId: u.id, action: "expense.category.create", entityType: "ExpenseCategory", entityId: c.id, metadata: { name: n } });
  return { ok: true, id: c.id };
}
/** Only custom categories can be renamed. Default names come from the translations. */
export async function renameCategory(u: U, id: string, name: string): Promise<{ ok: true } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const c = await db.expenseCategory.findUnique({ where: { id } });
  if (!c) return { ok: false, code: "notFound" };
  if (c.isDefault) return { ok: false, code: "systemCategory" };
  const n = clean(name, 60);
  if (n.length < 2) return { ok: false, code: "nameRequired" };
  if (await db.expenseCategory.findFirst({ where: { name: n, id: { not: id } } })) return { ok: false, code: "nameTaken" };
  await db.expenseCategory.update({ where: { id }, data: { name: n } });
  await audit({ actorId: u.id, action: "expense.category.rename", entityType: "ExpenseCategory", entityId: id, metadata: { from: c.name, to: n } });
  return { ok: true };
}
/** Categories are never deleted, only deactivated. "Salaries" is system-managed (payroll) and always active. */
export async function setCategoryActive(u: U, id: string, active: boolean): Promise<{ ok: true } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const c = await db.expenseCategory.findUnique({ where: { id } });
  if (!c) return { ok: false, code: "notFound" };
  if (c.key === SYSTEM_CATEGORY_KEY) return { ok: false, code: "systemCategory" };
  await db.expenseCategory.update({ where: { id }, data: { isActive: active } });
  await audit({ actorId: u.id, action: active ? "expense.category.activate" : "expense.category.deactivate", entityType: "ExpenseCategory", entityId: id });
  return { ok: true };
}
export async function salariesCategoryId(): Promise<string> {
  const c = await db.expenseCategory.upsert({ where: { key: SYSTEM_CATEGORY_KEY }, create: { key: SYSTEM_CATEGORY_KEY, isDefault: true }, update: {} });
  return c.id;
}

// ---------------------------------------------------------------- attachments (5 MB, real type from the bytes, admin only)
export function sniffAttachment(buf: Buffer): "pdf" | "jpg" | "png" | "webp" | null {
  if (buf.length >= 5 && buf.subarray(0, 5).toString("ascii") === "%PDF-") return "pdf";
  const img = sniffImage(buf);
  return img === "jpeg" ? "jpg" : img;
}
export async function saveAttachment(u: U, data: Buffer): Promise<{ ok: true; key: string } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  if (data.length > ATTACH_MAX) return { ok: false, code: "tooLarge" };
  const ext = sniffAttachment(data);
  if (!ext) return { ok: false, code: "badFile" };
  const key = `expenses/${randomUUID()}.${ext}`;
  await storage.put(key, data);
  return { ok: true, key };
}

// ---------------------------------------------------------------- create / edit / void
export interface ExpenseInput { date: string; amount: number; categoryId: string; payee: string; method: string; note: string; attachmentPath: string | null }
async function checkAttachment(key: string | null): Promise<boolean> { return key === null || (KEY_RE.test(key) && (await storage.size(key)) !== null); }

export async function createExpense(u: U, input: ExpenseInput, idempotencyKey: string, today: string): Promise<{ ok: true; id: string; duplicate: boolean } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const issue = validateExpense(input, today);
  if (issue) return { ok: false, code: issue };
  const existing = idempotencyKey ? await db.expense.findUnique({ where: { idempotencyKey }, select: { id: true } }) : null;
  if (existing) return { ok: true, id: existing.id, duplicate: true }; // a double submit returns the first expense
  const cat = await db.expenseCategory.findUnique({ where: { id: input.categoryId } });
  if (!cat || !cat.isActive) return { ok: false, code: "categoryInvalid" };
  if (cat.key === SYSTEM_CATEGORY_KEY) return { ok: false, code: "systemCategory" }; // salaries are created by payroll
  if (!(await checkAttachment(input.attachmentPath))) return { ok: false, code: "badFile" };
  try {
    const e = await db.$transaction(async (tx) => {
      const x = await tx.expense.create({ data: { date: input.date, amount: input.amount, categoryId: cat.id, payee: clean(input.payee, 120), method: input.method, note: clean(input.note, 500), attachmentPath: input.attachmentPath, createdById: u.id, idempotencyKey: idempotencyKey || null } });
      await audit({ actorId: u.id, action: "expense.create", entityType: "Expense", entityId: x.id, metadata: { amount: x.amount, date: x.date, category: cat.key ?? cat.name } }, tx);
      return x;
    });
    return { ok: true, id: e.id, duplicate: false };
  } catch {
    const again = idempotencyKey ? await db.expense.findUnique({ where: { idempotencyKey }, select: { id: true } }) : null; // two parallel submits: the unique key let one through
    return again ? { ok: true, id: again.id, duplicate: true } : { ok: false, code: "invalid" };
  }
}
/** Only note, category, payee and attachment can change. Amount and date need void + re-create. Payroll-linked expenses cannot be edited. */
export async function editExpense(u: U, id: string, input: { note: string; categoryId: string; payee: string; attachmentPath: string | null }): Promise<{ ok: true } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const e = await db.expense.findUnique({ where: { id }, include: { category: true } });
  if (!e) return { ok: false, code: "notFound" };
  if (e.status === "VOIDED") return { ok: false, code: "alreadyVoided" };
  if (e.payrollStatementId) return { ok: false, code: "payrollLinked" };
  const cat = await db.expenseCategory.findUnique({ where: { id: input.categoryId } });
  if (!cat || (!cat.isActive && cat.id !== e.categoryId)) return { ok: false, code: "categoryInvalid" };
  if (cat.key === SYSTEM_CATEGORY_KEY) return { ok: false, code: "systemCategory" };
  if (!(await checkAttachment(input.attachmentPath))) return { ok: false, code: "badFile" };
  await db.$transaction(async (tx) => {
    await tx.expense.update({ where: { id }, data: { note: clean(input.note, 500), payee: clean(input.payee, 120), categoryId: cat.id, attachmentPath: input.attachmentPath } });
    await audit({ actorId: u.id, action: "expense.update", entityType: "Expense", entityId: id, metadata: { fields: ["note", "payee", "category", "attachment"].filter((f) => (f === "category" ? e.categoryId !== cat.id : f === "attachment" ? e.attachmentPath !== input.attachmentPath : f === "note" ? e.note !== clean(input.note, 500) : e.payee !== clean(input.payee, 120))) } }, tx);
  });
  if (e.attachmentPath && e.attachmentPath !== input.attachmentPath) await storage.delete(e.attachmentPath);
  return { ok: true };
}
/** Never deleted: voided with a mandatory reason. The payout of a payroll statement is voided from the payroll screen. */
export async function voidExpense(u: U, id: string, reason: string): Promise<{ ok: true } | ExpErr> {
  if (!admin(u)) return { ok: false, code: "forbidden" };
  const r = clean(reason, 300);
  if (r.length < 3) return { ok: false, code: "reasonRequired" };
  const e = await db.expense.findUnique({ where: { id } });
  if (!e) return { ok: false, code: "notFound" };
  if (e.status === "VOIDED") return { ok: false, code: "alreadyVoided" };
  if (e.payrollStatementId) return { ok: false, code: "payrollLinked" };
  const done = await db.$transaction(async (tx) => {
    const upd = await tx.expense.updateMany({ where: { id, status: "ACTIVE" }, data: { status: "VOIDED", voidReason: r, voidedAt: new Date(), voidedById: u.id } });
    if (upd.count) await audit({ actorId: u.id, action: "expense.void", entityType: "Expense", entityId: id, metadata: { amount: e.amount, reason: r } }, tx);
    return upd.count;
  });
  return done ? { ok: true } : { ok: false, code: "alreadyVoided" };
}

// ---------------------------------------------------------------- list (shared by the screen and the export)
export interface ExpenseFilters { from?: string; to?: string; category?: string; method?: string; status?: string; q?: string; page?: number }
export const EXPENSES_PAGE = 25;
const dkey = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
export function expenseWhere(f: ExpenseFilters) {
  const and: object[] = [];
  const from = dkey(f.from), to = dkey(f.to);
  if (from) and.push({ date: { gte: from } });
  if (to) and.push({ date: { lte: to } });
  if (f.category) and.push({ categoryId: f.category });
  if (f.method && (EXPENSE_METHODS as readonly string[]).includes(f.method)) and.push({ method: f.method });
  if (f.status === "ACTIVE" || f.status === "VOIDED") and.push({ status: f.status });
  if (f.q?.trim()) { const q = f.q.trim().slice(0, 80); and.push({ OR: [{ payee: { contains: q, mode: "insensitive" } }, { note: { contains: q, mode: "insensitive" } }] }); }
  return and.length ? { AND: and } : {};
}
const select = { id: true, date: true, amount: true, payee: true, method: true, note: true, attachmentPath: true, status: true, voidReason: true, payrollStatementId: true, createdAt: true, category: { select: { id: true, key: true, name: true } }, createdBy: { select: { fullName: true } } } as const;
export async function listExpenses(u: U, f: ExpenseFilters) {
  if (!admin(u)) return null;
  const where = expenseWhere(f), page = Math.max(1, f.page ?? 1);
  const active = { AND: [where, { status: "ACTIVE" }] };
  const [total, rows, sum, byCat] = await Promise.all([
    db.expense.count({ where }),
    db.expense.findMany({ where, orderBy: [{ date: "desc" }, { createdAt: "desc" }], skip: (page - 1) * EXPENSES_PAGE, take: EXPENSES_PAGE, select }),
    db.expense.aggregate({ where: active, _sum: { amount: true }, _count: true }),
    db.expense.groupBy({ by: ["categoryId"], where: active, _sum: { amount: true } }),
  ]);
  const cats = await db.expenseCategory.findMany({ select: { id: true, key: true, name: true } });
  return {
    total, page, pages: Math.max(1, Math.ceil(total / EXPENSES_PAGE)), totals: { amount: sum._sum.amount ?? 0, count: sum._count },
    rows: rows.map((r) => ({ ...r, hasAttachment: !!r.attachmentPath, attachmentPath: undefined, createdAt: r.createdAt.toISOString() })),
    byCategory: byCat.map((b) => ({ categoryId: b.categoryId, key: cats.find((c) => c.id === b.categoryId)?.key ?? null, name: cats.find((c) => c.id === b.categoryId)?.name ?? null, amount: b._sum.amount ?? 0 })).sort((a, b) => b.amount - a.amount),
  };
}
export async function expensesForExport(u: U, f: ExpenseFilters, limit: number) {
  if (!admin(u)) return null;
  const rows = await db.expense.findMany({ where: expenseWhere(f), orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: limit + 1, select });
  return { truncated: rows.length > limit, rows: rows.slice(0, limit) };
}
export async function attachmentOf(u: U, id: string) {
  if (!admin(u)) return null;
  const e = await db.expense.findUnique({ where: { id }, select: { attachmentPath: true } });
  return e?.attachmentPath ?? null;
}
