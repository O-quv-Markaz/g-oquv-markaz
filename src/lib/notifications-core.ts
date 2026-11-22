/** Notification types and their translated templates (EN / UZ / RU). Pure: no database. */
export type NotificationType = "LEVEL_UP";
// STEP 7B EXTENSION POINT: "CHALLENGE_INVITE", "CHALLENGE_RESULT" ... add a template per type here.
export type Lang = "en" | "uz" | "ru";

type Payload = Record<string, string | number>;
interface Template { title: (p: Payload) => string; body: (p: Payload) => string; href: string }

export const NOTIFICATION_TEMPLATES: Record<NotificationType, Record<Lang, Template>> = {
  LEVEL_UP: {
    en: { title: (p) => `Level ${p.level} reached!`, body: () => "Great work. Keep learning to climb the leaderboard.", href: "/leaderboard" },
    uz: { title: (p) => `${p.level}-darajaga chiqdingiz!`, body: () => "Barakalla! Reytingda yuqoriga koʻtarilish uchun oʻrganishda davom eting.", href: "/leaderboard" },
    ru: { title: (p) => `Вы достигли ${p.level} уровня!`, body: () => "Отличная работа. Продолжайте учиться, чтобы подняться в рейтинге.", href: "/leaderboard" },
  },
};

export function safeLang(l: string | null | undefined): Lang { return l === "uz" || l === "ru" ? l : "en"; }
export function parsePayload(raw: string): Payload {
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Payload) : {};
  } catch { return {}; }
}
export interface RenderedNotification { title: string; body: string; href: string }
export function renderNotification(type: string, payloadJson: string, lang: string): RenderedNotification {
  const t = (NOTIFICATION_TEMPLATES as Record<string, Record<Lang, Template> | undefined>)[type]?.[safeLang(lang)];
  if (!t) return { title: type, body: "", href: "/notifications" };
  const p = parsePayload(payloadJson);
  return { title: t.title(p), body: t.body(p), href: t.href };
}
