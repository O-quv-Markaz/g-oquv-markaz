import "server-only";
import { z } from "zod";
import { audit } from "./audit";
import { PAYMENT_METHODS, type PaymentMethod } from "./billing-core";
import { db } from "./db";
import { can } from "./permissions";
import { putSettings } from "./settings";
import type { CurrentUser } from "./session";

export interface PaySettings { defaultMonthlyFee: number; methods: PaymentMethod[]; graceDays: number; dueSoonDays: number }
export const PAY_DEFAULTS: PaySettings = { defaultMonthlyFee: 500000, methods: [...PAYMENT_METHODS], graceDays: 3, dueSoonDays: 5 };
const int = (v: string | undefined, d: number) => { const n = Number(v); return v !== undefined && Number.isInteger(n) ? n : d; };

/** "Payments and prices": the default fee offered for new groups, which methods can be recorded, grace and due-soon days (the same keys the billing code already reads). */
export async function getPaySettings(): Promise<PaySettings> {
  const rows = await db.setting.findMany({ where: { key: { in: ["defaultMonthlyFee", "enabledPaymentMethods", "graceDays", "dueSoonDays"] } } });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const list = (m.get("enabledPaymentMethods") ?? "").split(",").filter((x): x is PaymentMethod => (PAYMENT_METHODS as string[]).includes(x));
  return { defaultMonthlyFee: Math.max(0, int(m.get("defaultMonthlyFee"), PAY_DEFAULTS.defaultMonthlyFee)), methods: list.length ? list : [...PAYMENT_METHODS], graceDays: int(m.get("graceDays"), PAY_DEFAULTS.graceDays), dueSoonDays: int(m.get("dueSoonDays"), PAY_DEFAULTS.dueSoonDays) };
}
export const paySchema = z.object({ defaultMonthlyFee: z.number().int().min(0).max(100_000_000), methods: z.array(z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]])).min(1), graceDays: z.number().int().min(0).max(30), dueSoonDays: z.number().int().min(0).max(30) });

export async function savePaySettings(u: Pick<CurrentUser, "id" | "role">, input: unknown): Promise<{ ok: true } | { ok: false; code: "forbidden" | "invalid" | "methodsRequired" }> {
  if (!can(u, "settings:payments")) return { ok: false, code: "forbidden" };
  const p = paySchema.safeParse(input);
  if (!p.success) return { ok: false, code: p.error.issues.some((i) => i.path[0] === "methods") ? "methodsRequired" : "invalid" };
  const before = await getPaySettings();
  await putSettings({ defaultMonthlyFee: p.data.defaultMonthlyFee, enabledPaymentMethods: [...new Set(p.data.methods)].join(","), graceDays: p.data.graceDays, dueSoonDays: p.data.dueSoonDays });
  await audit({ actorId: u.id, action: "settings.payments", entityType: "Setting", entityId: "payments", metadata: { from: before, to: p.data } });
  return { ok: true };
}
