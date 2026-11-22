"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { db } from "@/lib/db";
import { can } from "@/lib/permissions";
import { getNow } from "@/lib/now";
import { listOutbox, resendFailed } from "@/lib/outbox";
import { saveNotifySettings } from "@/lib/notify-settings";
import { confirmReset, requestReset } from "@/lib/password-reset";
import { clientIp } from "@/lib/rate-limit";
import { userForAction } from "@/lib/session";
import { isSimulated } from "@/lib/telegram";
import { handleUpdate } from "@/lib/telegram-bot";
import { guardianStatus, ownStatus, startGuardian, startVerify, unlinkOwn } from "@/lib/telegram-link";
import { NOTIFICATION_TYPES } from "@/lib/notifications-core";

const id = z.string().min(1).max(60);
const anyUser = () => userForAction(undefined, { allowMustChange: false });

// ---------------------------------------------------------------- linking (own account / a student's guardian)
export async function startVerifyAction() { const u = await anyUser(); return u ? startVerify(u) : ({ ok: false, code: "forbidden" } as const); }
export async function verifyStatusAction() { const u = await anyUser(); return u ? ownStatus(u.id) : null; }
export async function unlinkOwnAction() { const u = await anyUser(); return u ? unlinkOwn(u) : { ok: false }; }
export async function startGuardianAction(studentId: unknown) { const u = await anyUser(); const s = id.safeParse(studentId); return u && s.success ? startGuardian(u, s.data) : ({ ok: false, code: "forbidden" } as const); }
export async function guardianStatusAction(studentId: unknown) { const u = await anyUser(); const s = id.safeParse(studentId); return u && s.success ? guardianStatus(u, s.data) : null; }

/** Dev helper (simulator only, never in production): finishes the verification through the real bot code with the account's own phone. */
export async function simulateOwnVerifyAction(raw: unknown) {
  const u = await anyUser(); const t = z.string().min(8).max(64).safeParse(raw);
  if (!u || !t.success || !isSimulated() || process.env.NODE_ENV === "production") return { ok: false as const };
  const row = await db.user.findUnique({ where: { id: u.id }, select: { id: true, phone: true } }); if (!row) return { ok: false as const };
  const chat = 700000000 + (Math.abs(hash(row.id)) % 99999999);
  await handleUpdate({ message: { from: { id: chat, language_code: "en" }, chat: { id: chat }, text: `/start ${t.data}` } });
  await handleUpdate({ callback_query: { id: "sim", from: { id: chat }, data: `lang:${["en", "uz", "ru"].includes(u.preferredLocale) ? u.preferredLocale : "en"}`, message: { chat: { id: chat } } } });
  await handleUpdate({ message: { from: { id: chat }, chat: { id: chat }, contact: { phone_number: row.phone.replace("+", ""), user_id: chat } } });
  return { ok: true as const };
}
const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };

// ---------------------------------------------------------------- forgot password (public)
const phoneSchema = z.string().min(5).max(30);
export async function requestResetAction(phone: unknown) {
  const p = phoneSchema.safeParse(phone); if (!p.success) return { ok: false as const, code: "invalidPhone" as const };
  return requestReset(p.data, clientIp(await headers()), getNow());
}
export async function confirmResetAction(input: unknown) {
  const p = z.object({ phone: phoneSchema, code: z.string().max(10), password: z.string().max(200), confirm: z.string().max(200) }).safeParse(input);
  if (!p.success) return { ok: false as const, code: "invalidCode" as const };
  if (p.data.password !== p.data.confirm) return { ok: false as const, code: "mismatch" as const };
  return confirmReset(p.data.phone, p.data.code.trim(), p.data.password, clientIp(await headers()), getNow());
}

// ---------------------------------------------------------------- settings, preferences, message log (admin)
export async function saveNotifySettingsAction(input: unknown) { const u = await adminActor(); return u ? saveNotifySettings(u, input) : ({ ok: false, code: "forbidden" } as const); }
export async function listOutboxAction(f: unknown) {
  const u = await adminActor(); const p = z.object({ status: z.string().max(12).optional(), q: z.string().max(80).optional(), page: z.number().int().min(1).max(10000).optional() }).safeParse(f ?? {});
  return u && p.success ? listOutbox(u, p.data) : null;
}
export async function resendFailedAction(outboxId: unknown) { const u = await adminActor(); const s = id.nullable().safeParse(outboxId ?? null); return u && s.success ? resendFailed(u, s.data) : { ok: false as const }; }

export async function savePrefsAction(input: unknown) {
  const u = await anyUser();
  const p = z.array(z.object({ type: z.string().max(40), inApp: z.boolean(), telegram: z.boolean() })).max(40).safeParse(input);
  if (!u || !p.success || !can(u, "notification:own", { id: u.id })) return { ok: false as const };
  const valid = new Set<string>(NOTIFICATION_TYPES);
  for (const r of p.data) if (valid.has(r.type)) await db.notificationPref.upsert({ where: { userId_type: { userId: u.id, type: r.type } }, create: { userId: u.id, ...r }, update: { inApp: r.inApp, telegram: r.telegram } });
  return { ok: true as const };
}

// ---------------------------------------------------------------- simulator (admin, development, no token)
export async function simulatorAllowed() { return isSimulated() && process.env.NODE_ENV !== "production"; }
const simSchema = z.object({
  chatId: z.number().int().min(1).max(9_999_999_999),
  fromId: z.number().int().min(1).max(9_999_999_999).optional(),
  kind: z.enum(["start", "text", "lang", "contact"]),
  text: z.string().max(200).optional(), lang: z.enum(["en", "uz", "ru"]).optional(),
  phone: z.string().max(30).optional(), contactUserId: z.number().int().min(0).max(9_999_999_999).nullable().optional(),
});
export async function simulateAction(input: unknown) {
  const u = await adminActor(); const p = simSchema.safeParse(input);
  if (!u || !can(u, "telegram:simulate") || !(await simulatorAllowed()) || !p.success) return { ok: false as const };
  const d = p.data, from = { id: d.fromId ?? d.chatId, language_code: "en" }, chat = { id: d.chatId };
  if (d.kind === "start" || d.kind === "text") await handleUpdate({ message: { from, chat, text: d.kind === "start" ? `/start${d.text ? ` ${d.text}` : ""}` : d.text ?? "" } });
  else if (d.kind === "lang") await handleUpdate({ callback_query: { id: "sim", from, data: `lang:${d.lang ?? "en"}`, message: { chat } } });
  else await handleUpdate({ message: { from, chat, contact: { phone_number: d.phone ?? "", ...(d.contactUserId === null ? {} : { user_id: d.contactUserId ?? from.id }) } } });
  return { ok: true as const };
}
export async function simulatorMessagesAction(chatId: unknown) {
  const u = await adminActor(); const c = z.number().int().min(1).safeParse(chatId);
  if (!u || !(await simulatorAllowed()) || !c.success) return null;
  const rows = await db.outbox.findMany({ where: { chatId: String(c.data) }, orderBy: { createdAt: "asc" }, take: 40 });
  return rows.map((r) => ({ id: r.id, text: r.text, status: r.status, key: r.templateKey, at: r.createdAt.toISOString() }));
}
