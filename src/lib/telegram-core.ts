/**
 * Telegram and notification rules without I/O: tokens, codes, contact verification, quiet hours, reminder schedules, bot texts.
 * Dates are Asia/Tashkent (UTC+5, no DST). Secrets (tokens, codes) are only ever compared by hash and never logged.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { addDays, diffDays } from "./billing-core";
import { normalizeUzPhone } from "./phone";

export type BotLang = "en" | "uz" | "ru";
export const BOT_LANGS: BotLang[] = ["uz", "ru", "en"];
export const isBotLang = (s: unknown): s is BotLang => s === "en" || s === "uz" || s === "ru";

// ---------------------------------------------------------------- tokens and codes
export const TOKEN_TTL_MS = 15 * 60_000, CODE_TTL_MS = 10 * 60_000, MAX_ATTEMPTS = 5;
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
/** 24 random bytes -> 32 URL-safe characters (fits Telegram's 64-character /start parameter). */
export const newToken = () => randomBytes(24).toString("base64url");
export const hashToken = (raw: string) => sha(`tg-token:${raw}`);
export const newCode = () => String(randomInt(0, 1_000_000)).padStart(6, "0");
/** Salted with the user id so equal codes of different users hash differently. */
export const hashCode = (code: string, userId: string) => sha(`reset:${userId}:${code}`);
export function safeEqual(a: string, b: string): boolean { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); }

export type SecretState = "ok" | "expired" | "used" | "locked";
export function secretState(r: { expiresAt: Date; usedAt: Date | null; attempts: number }, now: Date): SecretState {
  if (r.usedAt) return "used";
  if (r.expiresAt.getTime() <= now.getTime()) return "expired";
  if (r.attempts >= MAX_ATTEMPTS) return "locked";
  return "ok";
}

// ---------------------------------------------------------------- contact verification
/**
 * A shared contact proves the phone only when Telegram says the contact IS the sender (contact.user_id === message.from.id,
 * so a forwarded or typed-in contact card of somebody else is useless) AND the number equals the expected one.
 */
export function contactMatches(i: { contactUserId: number | string | undefined | null; fromId: number | string | undefined | null; contactPhone: string | undefined; expectedPhone: string | null | undefined }): boolean {
  if (i.contactUserId === undefined || i.contactUserId === null || i.fromId === undefined || i.fromId === null) return false;
  if (String(i.contactUserId) !== String(i.fromId)) return false;
  const shared = normalizeUzPhone(String(i.contactPhone ?? "").startsWith("+") ? String(i.contactPhone) : `+${String(i.contactPhone ?? "").replace(/\D/g, "")}`);
  return !!shared && !!i.expectedPhone && shared === i.expectedPhone;
}

// ---------------------------------------------------------------- quiet hours (Tashkent)
const toMin = (hhmm: string) => { const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm); return m ? Math.min(1439, Number(m[1]) * 60 + Number(m[2])) : 0; };
const localMinutes = (now: Date) => (now.getUTCHours() * 60 + now.getUTCMinutes() + 300) % 1440;
export function inQuietHours(now: Date, start: string, end: string): boolean {
  const s = toMin(start), e = toMin(end), m = localMinutes(now);
  if (s === e) return false;
  return s < e ? m >= s && m < e : m >= s || m < e;
}
/** The next instant the quiet period ends (or `now` when it is not quiet). */
export function quietEndsAt(now: Date, start: string, end: string): Date {
  if (!inQuietHours(now, start, end)) return now;
  const s = toMin(start), e = toMin(end), m = localMinutes(now);
  const minutesUntil = m < e && !(s < e && m >= s) ? e - m : (e - m + 1440) % 1440 || 1440;
  const t = new Date(now.getTime() + minutesUntil * 60_000); t.setUTCSeconds(0, 0); return t;
}

// ---------------------------------------------------------------- payment reminders
/** "Due soon": exactly `n` days before the due date (one reminder per invoice). */
export const dueSoonNow = (dueDate: string, today: string, n: number) => n >= 0 && diffDays(today, dueDate) === n;
/**
 * Overdue reminders: the k-th (1..max) becomes due `k * every` days after the end of the grace period. Returns the step that should
 * be sent now (the latest reached, so an old invoice does not trigger a burst), or 0.
 */
export function overdueStep(dueDate: string, graceDays: number, today: string, every: number, max: number): number {
  const late = diffDays(addDays(dueDate, graceDays), today);
  if (late < 1 || every < 1 || max < 1) return 0;
  return Math.min(max, Math.floor((late - 1) / every) + 1); // 1st reminder the day after grace ends, then every `every` days
}

// ---------------------------------------------------------------- low attendance
export interface LowRule { rateBelow: number; windowDays: number; absentRun: number }
/** rows: finished lessons of the last `windowDays`, newest first. `percent` is the unified attendance function's result. */
export function lowAttendanceReason(percent: number | null, run: number, counted: number, r: LowRule): "rate" | "streak" | null {
  if (r.absentRun > 0 && run >= r.absentRun) return "streak";
  if (percent !== null && counted >= 3 && percent < r.rateBelow) return "rate";
  return null;
}
/** ISO week key for "at most once a week per student" (week starts Monday). */
export function weekKey(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`); const day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- bot texts (EN / UZ / RU)
type Vars = Record<string, string | number>;
const fill = (s: string, v: Vars = {}) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
export const BOT_TEXTS = {
  chooseLang: { en: "Choose a language / Tilni tanlang / Выберите язык", uz: "Choose a language / Tilni tanlang / Выберите язык", ru: "Choose a language / Tilni tanlang / Выберите язык" },
  langSet: { en: "Language set to English.", uz: "Til oʻzgartirildi: oʻzbekcha.", ru: "Язык изменён: русский." },
  welcome: { en: "Hello! Open the link on the website (Verify in Telegram) to connect your account.", uz: "Salom! Hisobingizni ulash uchun saytdagi havolani (Telegramda tasdiqlash) oching.", ru: "Здравствуйте! Чтобы подключить аккаунт, откройте ссылку на сайте («Подтвердить в Telegram»)." },
  shareAsk: { en: "To continue, tap the button below and share your phone number.", uz: "Davom etish uchun quyidagi tugmani bosib, telefon raqamingizni ulashing.", ru: "Чтобы продолжить, нажмите кнопку ниже и поделитесь номером телефона." },
  shareButton: { en: "Share my phone number", uz: "Telefon raqamimni ulashish", ru: "Поделиться номером телефона" },
  verified: { en: "Done! Your phone number is verified and Telegram is connected. You can return to the website.", uz: "Tayyor! Telefon raqamingiz tasdiqlandi va Telegram ulandi. Saytga qaytishingiz mumkin.", ru: "Готово! Номер подтверждён, Telegram подключён. Можно вернуться на сайт." },
  linkedStaff: { en: "Telegram is connected to your account.", uz: "Telegram hisobingizga ulandi.", ru: "Telegram подключён к вашему аккаунту." },
  guardianLinked: { en: "Connected. You will receive messages about: {names}.", uz: "Ulandi. Siz quyidagilar haqida xabar olasiz: {names}.", ru: "Подключено. Вы будете получать сообщения о: {names}." },
  wrongContact: { en: "This contact does not match. Share your own phone number using the button.", uz: "Bu kontakt mos kelmadi. Tugma orqali oʻz raqamingizni ulashing.", ru: "Контакт не подходит. Поделитесь своим номером с помощью кнопки." },
  badToken: { en: "This link is invalid or has expired. Please request a new one on the website.", uz: "Havola yaroqsiz yoki muddati tugagan. Saytdan yangisini oling.", ru: "Ссылка недействительна или устарела. Запросите новую на сайте." },
  stopped: { en: "You will no longer receive messages. To connect again, use the link on the website.", uz: "Endi xabar olmaysiz. Qayta ulash uchun saytdagi havoladan foydalaning.", ru: "Вы больше не будете получать сообщения. Чтобы подключиться снова, используйте ссылку на сайте." },
  resetCode: { en: "Password reset code: {code}\nValid for 10 minutes. Never share it with anyone.", uz: "Parolni tiklash kodi: {code}\n10 daqiqa amal qiladi. Uni hech kimga bermang.", ru: "Код для сброса пароля: {code}\nДействует 10 минут. Никому его не сообщайте." },
  passwordChanged: { en: "Your password was changed. If this was not you, contact the center immediately.", uz: "Parolingiz oʻzgartirildi. Agar bu siz boʻlmasangiz, markazga darhol murojaat qiling.", ru: "Ваш пароль изменён. Если это были не вы, срочно свяжитесь с центром." },
  help: { en: "/start – connect, /language – change language, /stop – stop messages", uz: "/start – ulash, /language – tilni oʻzgartirish, /stop – xabarlarni toʻxtatish", ru: "/start – подключить, /language – сменить язык, /stop – остановить сообщения" },
} satisfies Record<string, Record<BotLang, string>>;
export type BotKey = keyof typeof BOT_TEXTS;
export const botText = (key: BotKey, lang: BotLang, v?: Vars) => fill(BOT_TEXTS[key][lang], v);

// ---------------------------------------------------------------- sessions after a password reset
/** True when the session (login time in epoch seconds) is older than the last password reset: such sessions are rejected. */
export function sessionPredatesPasswordChange(loginAtSec: number, changedAt: Date | null): boolean {
  return !!changedAt && loginAtSec < Math.floor(changedAt.getTime() / 1000);
}
