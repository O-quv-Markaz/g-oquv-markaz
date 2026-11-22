"use server";

import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { attachmentOf, createCategory, createExpense, editExpense, renameCategory, setCategoryActive, voidExpense } from "@/lib/expense-db";
import { getNow } from "@/lib/now";
import { localDateKey } from "@/lib/schedule";

const id = z.string().min(1).max(60);
const text = (n: number) => z.string().max(n).default("");
const expenseSchema = z.object({ date: z.string().max(10), amount: z.number().int().min(0).max(100_000_000_000), categoryId: id.or(z.literal("")), payee: text(120), method: z.string().max(20), note: text(500), attachmentPath: z.string().max(80).nullable().default(null) });
const bad = { ok: false as const, code: "invalid" as const };
const noAuth = { ok: false as const, code: "forbidden" as const };

export async function createExpenseAction(input: unknown, idempotencyKey: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const p = expenseSchema.safeParse(input), k = z.string().min(8).max(80).safeParse(idempotencyKey);
  if (!p.success || !k.success) return bad;
  return createExpense(u, p.data, k.data, localDateKey(getNow()));
}
/** `attachment`: "keep" (unchanged), "remove", or the storage key returned by the upload route. */
export async function editExpenseAction(expenseId: unknown, input: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const i = id.safeParse(expenseId), p = z.object({ note: text(500), categoryId: id, payee: text(120), attachment: z.string().max(80) }).safeParse(input);
  if (!i.success || !p.success) return bad;
  const { attachment, ...rest } = p.data;
  const attachmentPath = attachment === "keep" ? await attachmentOf(u, i.data) : attachment === "remove" ? null : attachment;
  return editExpense(u, i.data, { ...rest, attachmentPath });
}
export async function voidExpenseAction(expenseId: unknown, reason: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const i = id.safeParse(expenseId), r = z.string().max(300).safeParse(reason);
  return i.success && r.success ? voidExpense(u, i.data, r.data) : bad;
}
export async function createCategoryAction(name: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const n = z.string().max(80).safeParse(name); return n.success ? createCategory(u, n.data) : bad;
}
export async function renameCategoryAction(categoryId: unknown, name: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const i = id.safeParse(categoryId), n = z.string().max(80).safeParse(name); return i.success && n.success ? renameCategory(u, i.data, n.data) : bad;
}
export async function setCategoryActiveAction(categoryId: unknown, active: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const i = id.safeParse(categoryId); return i.success && typeof active === "boolean" ? setCategoryActive(u, i.data, active) : bad;
}
