import "server-only";
import { z } from "zod";
import { audit } from "./audit";
import { db } from "./db";
import { can } from "./permissions";
import { putSettings } from "./settings";
import type { CurrentUser } from "./session";

export const PHONE_VERIFICATION = ["OFF", "OPTIONAL", "REQUIRED"] as const;
export type PhoneVerification = (typeof PHONE_VERIFICATION)[number];
export interface NotifySettings {
  phoneVerification: PhoneVerification;
  quietEnabled: boolean; quietStart: string; quietEnd: string;
  absenceEnabled: boolean; absenceToGuardian: boolean; absenceToStudent: boolean;
  lowEnabled: boolean; lowRate: number; lowDays: number; lowRun: number; lowToTeacher: boolean; lowToAdmin: boolean; lowToGuardian: boolean;
  dueEnabled: boolean; dueDays: number; overdueEnabled: boolean; overdueEvery: number; overdueMax: number; payToGuardian: boolean;
  /** Stage 4 (parents): notices to PARENT accounts, who may see parent phones, lesson reminder and the weekly report */
  parentNotices: boolean; teacherSeesParentPhone: boolean;
  lessonReminderEnabled: boolean; lessonReminderMinutes: number;
  weeklyEnabled: boolean; weeklyDay: number; weeklyTime: string;
}
export const NOTIFY_DEFAULTS: NotifySettings = {
  phoneVerification: "OPTIONAL", quietEnabled: true, quietStart: "21:00", quietEnd: "08:00",
  absenceEnabled: true, absenceToGuardian: true, absenceToStudent: false,
  lowEnabled: true, lowRate: 70, lowDays: 30, lowRun: 3, lowToTeacher: true, lowToAdmin: true, lowToGuardian: false,
  dueEnabled: true, dueDays: 3, overdueEnabled: true, overdueEvery: 3, overdueMax: 3, payToGuardian: false,
  parentNotices: true, teacherSeesParentPhone: true, lessonReminderEnabled: true, lessonReminderMinutes: 60, weeklyEnabled: true, weeklyDay: 0, weeklyTime: "18:00",
};
const hhmm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/);
export const notifySchema = z.object({
  phoneVerification: z.enum(PHONE_VERIFICATION), quietEnabled: z.boolean(), quietStart: hhmm, quietEnd: hhmm,
  absenceEnabled: z.boolean(), absenceToGuardian: z.boolean(), absenceToStudent: z.boolean(),
  lowEnabled: z.boolean(), lowRate: z.number().int().min(1).max(100), lowDays: z.number().int().min(7).max(180), lowRun: z.number().int().min(0).max(20), lowToTeacher: z.boolean(), lowToAdmin: z.boolean(), lowToGuardian: z.boolean(),
  dueEnabled: z.boolean(), dueDays: z.number().int().min(0).max(30), overdueEnabled: z.boolean(), overdueEvery: z.number().int().min(1).max(30), overdueMax: z.number().int().min(1).max(10), payToGuardian: z.boolean(),
  parentNotices: z.boolean(), teacherSeesParentPhone: z.boolean(), lessonReminderEnabled: z.boolean(), lessonReminderMinutes: z.number().int().min(15).max(720),
  weeklyEnabled: z.boolean(), weeklyDay: z.number().int().min(0).max(6), weeklyTime: hhmm,
});
const KEYS = Object.keys(NOTIFY_DEFAULTS) as (keyof NotifySettings)[];
const k = (key: string) => `n.${key}`;

/** Parses the stored strings; anything missing or invalid falls back to the default. */
export function parseNotify(m: ReadonlyMap<string, string>): NotifySettings {
  const out: Record<string, unknown> = { ...NOTIFY_DEFAULTS };
  for (const key of KEYS) {
    const raw = m.get(k(key)); if (raw === undefined) continue;
    const d = NOTIFY_DEFAULTS[key];
    out[key] = typeof d === "boolean" ? raw === "true" : typeof d === "number" ? Number(raw) : raw;
  }
  const p = notifySchema.safeParse(out);
  return p.success ? p.data : NOTIFY_DEFAULTS;
}
export async function getNotifySettings(client: Pick<typeof db, "setting"> = db): Promise<NotifySettings> {
  const rows = await client.setting.findMany({ where: { key: { startsWith: "n." } } });
  return parseNotify(new Map(rows.map((r) => [r.key, r.value])));
}
export async function saveNotifySettings(u: Pick<CurrentUser, "id" | "role">, input: unknown): Promise<{ ok: true } | { ok: false; code: "forbidden" | "invalid" }> {
  if (!can(u, "settings:notifications")) return { ok: false, code: "forbidden" };
  const p = notifySchema.safeParse(input);
  if (!p.success) return { ok: false, code: "invalid" };
  const before = await getNotifySettings();
  await putSettings(Object.fromEntries(KEYS.map((key) => [k(key), String(p.data[key])])));
  await audit({ actorId: u.id, action: "settings.notifications", entityType: "Setting", entityId: "notifications", metadata: { changed: KEYS.filter((key) => before[key] !== p.data[key]) } });
  return { ok: true };
}
