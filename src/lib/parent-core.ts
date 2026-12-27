import { localMinutes, localWeekday } from "./schedule";

/** Is it the configured weekday (0 = Sunday) in Tashkent and at or after the configured "HH:MM"? Pure. */
export function parentNotifyReady(now: Date, weekday: number, hhmm: string): boolean {
  if (localWeekday(now) !== weekday) return false;
  const [h, m] = hhmm.split(":").map(Number);
  return localMinutes(now) >= (h ?? 0) * 60 + (m ?? 0);
}
