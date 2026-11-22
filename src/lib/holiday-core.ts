/** Holidays: validation and date helpers. Lessons on holiday dates behave exactly like cancelled lessons. Pure (no database). */
import { z } from "zod";
import { addDaysToKey, weekdayOfKey } from "./schedule";
import { sanitizeText } from "./center-core";

export interface HolidayLike { id?: string; name: string; startDate: string; endDate: string }
export const HOLIDAY_PREFIX = "HOLIDAY:";
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, { error: "dateInvalid" }).refine((s) => !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s), { error: "dateInvalid" });
export const holidaySchema = z.object({
  name: z.string().max(200).transform((s) => sanitizeText(s)).pipe(z.string().min(2, { error: "holidayNameRequired" }).max(80, { error: "tooLong" })),
  startDate: dateKey, endDate: dateKey,
}).refine((v) => v.endDate >= v.startDate, { error: "endBeforeStart", path: ["endDate"] }).refine((v) => v.endDate <= addDaysToKey(v.startDate, 120), { error: "holidayTooLong", path: ["endDate"] });

export const holidayOn = <H extends HolidayLike>(list: readonly H[], key: string): H | null => list.find((h) => h.startDate <= key && key <= h.endDate) ?? null;
export const holidayReason = (name: string) => `${HOLIDAY_PREFIX}${name}`;
export const holidayNameOf = (reason: string | null | undefined): string | null => (reason && reason.startsWith(HOLIDAY_PREFIX) ? reason.slice(HOLIDAY_PREFIX.length) : null);

/** Lesson keys (group:schedule:date) falling on holidays inside [from, to], for groups with the given weekly slots. Merged into the "cancelled" map. */
export function holidayLessonKeys(
  holidays: readonly HolidayLike[], groups: readonly { id: string; schedule: readonly { id: string; weekday: number }[] }[], from: string, to: string, keyOf: (g: string, s: string, d: string) => string,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const h of holidays) {
    const lo = h.startDate > from ? h.startDate : from, hi = h.endDate < to ? h.endDate : to;
    for (let d = lo; d <= hi; d = addDaysToKey(d, 1)) {
      const wd = weekdayOfKey(d);
      for (const g of groups) for (const s of g.schedule) if (s.weekday === wd) out.set(keyOf(g.id, s.id, d), holidayReason(h.name));
    }
  }
  return out;
}
