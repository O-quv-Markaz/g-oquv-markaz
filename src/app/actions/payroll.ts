"use server";

import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { getNow } from "@/lib/now";
import { addAdjustment, addPayConfig, approve, calculateMonth, markPaid, removeAdjustment, unapprove, voidPayout } from "@/lib/payroll-db";
import { percentToBps } from "@/lib/payroll-core";
import { localDateKey } from "@/lib/schedule";

const id = z.string().min(1).max(60);
const bad = { ok: false as const, code: "invalid" as const };
const noAuth = { ok: false as const, code: "forbidden" as const };
const money = z.union([z.number().int().min(0).max(100_000_000_000), z.null()]);

/** The percentage is entered as "12.5" (%) and stored as basis points. */
export async function addPayConfigAction(teacherId: unknown, input: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const t = id.safeParse(teacherId), p = z.object({ effectiveFrom: z.string().max(10), fixedAmount: money, percent: z.union([z.string().max(8), z.number(), z.null()]), perLessonRate: money }).safeParse(input);
  if (!t.success || !p.success) return bad;
  const raw = p.data.percent; let percentBps: number | null = null;
  if (raw !== null && String(raw).trim() !== "") { percentBps = percentToBps(raw); if (percentBps === null) return { ok: false as const, code: "percentInvalid" as const }; }
  return addPayConfig(u, t.data, { effectiveFrom: p.data.effectiveFrom, fixedAmount: p.data.fixedAmount, percentBps, perLessonRate: p.data.perLessonRate });
}
export async function calculatePayrollAction(month: unknown) { const u = await adminActor(); const m = z.string().max(7).safeParse(month); return !u ? noAuth : m.success ? calculateMonth(u, m.data, getNow()) : bad; }
export async function addAdjustmentAction(statementId: unknown, amount: unknown, reason: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const s = id.safeParse(statementId), a = z.number().int().min(-100_000_000_000).max(100_000_000_000).safeParse(amount), r = z.string().max(200).safeParse(reason);
  return s.success && a.success && r.success ? addAdjustment(u, s.data, a.data, r.data) : bad;
}
export async function removeAdjustmentAction(adjustmentId: unknown) { const u = await adminActor(); const a = id.safeParse(adjustmentId); return !u ? noAuth : a.success ? removeAdjustment(u, a.data) : bad; }
export async function approvePayrollAction(statementId: unknown) { const u = await adminActor(); const s = id.safeParse(statementId); return !u ? noAuth : s.success ? approve(u, s.data, getNow()) : bad; }
export async function unapprovePayrollAction(statementId: unknown, reason: unknown) { const u = await adminActor(); const s = id.safeParse(statementId), r = z.string().max(300).safeParse(reason); return !u ? noAuth : s.success && r.success ? unapprove(u, s.data, r.data) : bad; }
export async function markPaidAction(statementId: unknown, input: unknown) {
  const u = await adminActor(); if (!u) return noAuth;
  const s = id.safeParse(statementId), p = z.object({ date: z.string().max(10), method: z.string().max(20), note: z.string().max(300).default("") }).safeParse(input);
  const now = getNow();
  return s.success && p.success ? markPaid(u, s.data, p.data, localDateKey(now), now) : bad;
}
export async function voidPayoutAction(statementId: unknown, reason: unknown) { const u = await adminActor(); const s = id.safeParse(statementId), r = z.string().max(300).safeParse(reason); return !u ? noAuth : s.success && r.success ? voidPayout(u, s.data, r.data) : bad; }
