import "server-only";
import { audit } from "./audit";
import { resetFinalizeThrottle } from "./attendance-db";
import { db } from "./db";
import { holidaySchema, type HolidayLike } from "./holiday-core";

export async function listHolidays(): Promise<(HolidayLike & { id: string })[]> {
  return db.holiday.findMany({ orderBy: { startDate: "desc" }, select: { id: true, name: true, startDate: true, endDate: true } });
}
export async function loadHolidays(fromKey: string, toKey: string): Promise<(HolidayLike & { id: string })[]> {
  return db.holiday.findMany({ where: { startDate: { lte: toKey }, endDate: { gte: fromKey } }, orderBy: { startDate: "asc" }, select: { id: true, name: true, startDate: true, endDate: true } });
}

/** System-generated absences inside the dates: the only records a holiday may remove (QR and MANUAL records are always kept). */
const systemAbsent = (start: string, end: string) => ({ lessonDate: { gte: start, lte: end }, status: "ABSENT", source: "SYSTEM", checkInAt: null, checkOutAt: null });
export const countAffected = (start: string, end: string) => db.attendance.count({ where: systemAbsent(start, end) });

type Parsed = { ok: true; data: { name: string; startDate: string; endDate: string } } | { ok: false; errors: Record<string, string> };
function parse(input: unknown): Parsed {
  const p = holidaySchema.safeParse(input);
  return p.success ? { ok: true, data: p.data } : { ok: false, errors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])) };
}
export async function previewHoliday(input: unknown): Promise<{ ok: true; affected: number } | { ok: false; errors: Record<string, string> }> {
  const p = parse(input);
  return p.ok ? { ok: true, affected: await countAffected(p.data.startDate, p.data.endDate) } : p;
}

/**
 * Creates or edits a holiday. When it covers dates that already have SYSTEM absences the caller must pass `confirmed`
 * (the UI shows the count first); then exactly those records are removed and the action is audited.
 */
export async function saveHoliday(actorId: string, input: unknown, id: string | null, confirmed: boolean, today: string) {
  const p = parse(input);
  if (!p.ok) return p;
  const d = p.data;
  const affected = d.startDate <= today ? await countAffected(d.startDate, d.endDate) : 0;
  if (affected > 0 && !confirmed) return { ok: false as const, errors: { form: "needsConfirm" }, affected };
  if (id && !(await db.holiday.findUnique({ where: { id }, select: { id: true } }))) return { ok: false as const, errors: { form: "notFound" } };
  const saved = await db.$transaction(async (tx) => {
    const h = id ? await tx.holiday.update({ where: { id }, data: d }) : await tx.holiday.create({ data: { ...d, createdById: actorId } });
    let removed = 0;
    if (affected > 0) removed = (await tx.attendance.deleteMany({ where: systemAbsent(d.startDate, d.endDate) })).count;
    await audit({ actorId, action: id ? "holiday.update" : "holiday.create", entityType: "Holiday", entityId: h.id, metadata: { ...d, removedSystemAbsences: removed } }, tx);
    return h;
  });
  resetFinalizeThrottle();
  return { ok: true as const, id: saved.id, removed: affected };
}
/** Deleting does not recreate anything: finalization simply applies to dates that are not finalized yet. */
export async function deleteHoliday(actorId: string, id: string) {
  const h = await db.holiday.findUnique({ where: { id } });
  if (!h) return { ok: false as const };
  await db.$transaction(async (tx) => { await tx.holiday.delete({ where: { id } }); await audit({ actorId, action: "holiday.delete", entityType: "Holiday", entityId: id, metadata: { name: h.name, startDate: h.startDate, endDate: h.endDate } }, tx); });
  resetFinalizeThrottle();
  return { ok: true as const };
}
