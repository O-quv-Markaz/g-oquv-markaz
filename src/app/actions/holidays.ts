"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { deleteHoliday, previewHoliday, saveHoliday } from "@/lib/holiday-db";
import { getNow } from "@/lib/now";
import { can } from "@/lib/permissions";
import { localDateKey } from "@/lib/schedule";

async function admin() { const u = await adminActor(); return u && can(u, "holiday:manage") ? u : null; }

export async function previewHolidayAction(input: unknown) {
  if (!(await admin())) return { ok: false as const, errors: { form: "forbidden" } };
  return previewHoliday(input);
}
export async function saveHolidayAction(input: unknown, id: unknown, confirmed: unknown) {
  const u = await admin();
  if (!u) return { ok: false as const, errors: { form: "forbidden" } };
  const r = await saveHoliday(u.id, input, z.string().min(1).max(40).nullable().catch(null).parse(id ?? null), confirmed === true, localDateKey(getNow()));
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
export async function deleteHolidayAction(id: unknown) {
  const u = await admin(); const p = z.string().min(1).max(40).safeParse(id);
  if (!u || !p.success) return { ok: false as const };
  const r = await deleteHoliday(u.id, p.data);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
