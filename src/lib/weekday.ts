/** Localized weekday names via Intl (0 = Sunday). 2024-01-07 was a Sunday. */
export function weekdayName(locale: string, weekday: number, style: "short" | "long" = "short"): string {
  const d = new Date(Date.UTC(2024, 0, 7 + weekday));
  const s = new Intl.DateTimeFormat(locale, { weekday: style, timeZone: "UTC" }).format(d);
  return s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);
}
export function formatDay(locale: string, iso: string | Date, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) {
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: "Asia/Tashkent" }).format(typeof iso === "string" ? new Date(iso) : iso);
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
