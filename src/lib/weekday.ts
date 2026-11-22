import { localDateKey } from "./schedule";

/**
 * Names are explicit tables instead of Intl: Node and browsers ship different CLDR data for Uzbek,
 * which caused server/client text mismatches (hydration errors). 0 = Sunday.
 */
const WEEKDAYS: Record<string, { short: string[]; long: string[] }> = {
  en: { short: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], long: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] },
  uz: { short: ["Yak", "Dush", "Sesh", "Chor", "Pay", "Jum", "Shan"], long: ["Yakshanba", "Dushanba", "Seshanba", "Chorshanba", "Payshanba", "Juma", "Shanba"] },
  ru: { short: ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"], long: ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"] },
};
const MONTHS: Record<string, string[]> = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  uz: ["yan", "fev", "mar", "apr", "may", "iyn", "iyl", "avg", "sen", "okt", "noy", "dek"],
  ru: ["янв.", "февр.", "мар.", "апр.", "мая", "июн.", "июл.", "авг.", "сент.", "окт.", "нояб.", "дек."],
};

export function weekdayName(locale: string, weekday: number, style: "short" | "long" = "short"): string {
  return (WEEKDAYS[locale] ?? WEEKDAYS.en!)[style][((weekday % 7) + 7) % 7]!;
}

/** "21 Nov 2026" in the center's timezone, identical on server and client. */
export function formatDay(locale: string, iso: string | Date): string {
  const key = localDateKey(typeof iso === "string" ? new Date(iso) : iso);
  const [y, m, d] = key.split("-").map(Number) as [number, number, number];
  return `${d} ${(MONTHS[locale] ?? MONTHS.en!)[m - 1]} ${y}`;
}

/** "Mon, Wed 10:00–11:30 · Fri 16:00–17:00" (Monday first, slots with equal times merged). */
export function scheduleSummary(locale: string, slots: { weekday: number; startTime: string; endTime: string }[]): string {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const byTime = new Map<string, number[]>();
  for (const s of [...slots].sort((a, b) => order.indexOf(a.weekday) - order.indexOf(b.weekday) || a.startTime.localeCompare(b.startTime))) {
    const k = `${s.startTime}–${s.endTime}`;
    byTime.set(k, [...(byTime.get(k) ?? []), s.weekday]);
  }
  return [...byTime.entries()].map(([time, days]) => `${days.map((d) => weekdayName(locale, d)).join(", ")} ${time}`).join(" · ");
}

/** "09:41" in the center's timezone (UTC+5), identical on server and client. */
export function timeOfDay(iso: string | Date): string {
  const d = new Date((typeof iso === "string" ? new Date(iso) : iso).getTime() + 5 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** "2026-03" -> "Mar" (locale tables, identical on server and client). */
export function monthShort(locale: string, ym: string): string {
  return (MONTHS[locale] ?? MONTHS.en!)[Number(ym.slice(5, 7)) - 1] ?? ym;
}

const MONTHS_LONG: Record<string, string[]> = {
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentyabr", "oktyabr", "noyabr", "dekabr"],
  ru: ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
};
/** "2026-03" -> "March 2026" / "mart 2026" / "март 2026". Capitalised unless `inSentence` (Uzbek and Russian month names are lower case mid-sentence). */
export function monthLong(locale: string, ym: string, inSentence = false): string {
  const name = (MONTHS_LONG[locale] ?? MONTHS_LONG.en!)[Number(ym.slice(5, 7)) - 1] ?? ym;
  return `${inSentence || locale === "en" ? name : name.charAt(0).toUpperCase() + name.slice(1)} ${ym.slice(0, 4)}`;
}
/** "2026-03-09" -> "9 Mar 2026" (locale tables, identical on server and client). */
export function dayMedium(locale: string, ymd: string): string {
  return `${Number(ymd.slice(8, 10))} ${monthShort(locale, ymd)} ${ymd.slice(0, 4)}`;
}
