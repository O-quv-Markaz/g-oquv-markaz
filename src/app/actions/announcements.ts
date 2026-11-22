"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffActor } from "@/lib/action-utils";
import { deleteAnnouncement, saveAnnouncement, setAnnouncementStatus } from "@/lib/announcement-db";
import { getNow } from "@/lib/now";

const id = z.string().min(1).max(40);
const refresh = () => revalidatePath("/", "layout");

export async function saveAnnouncementAction(input: unknown, announcementId: unknown) {
  const u = await staffActor();
  if (!u) return { ok: false as const, code: "forbidden" as const };
  const r = await saveAnnouncement(u, input, id.nullable().catch(null).parse(announcementId ?? null), getNow());
  if (r.ok) refresh();
  return r;
}
export async function setAnnouncementStatusAction(aid: unknown, status: unknown) {
  const u = await staffActor(); const a = id.safeParse(aid), s = z.enum(["ARCHIVED", "DRAFT"]).safeParse(status);
  if (!u || !a.success || !s.success) return { ok: false as const, code: "forbidden" as const };
  const r = await setAnnouncementStatus(u, a.data, s.data);
  if (r.ok) refresh();
  return r;
}
export async function deleteAnnouncementAction(aid: unknown) {
  const u = await staffActor(); const a = id.safeParse(aid);
  if (!u || !a.success) return { ok: false as const, code: "forbidden" as const };
  const r = await deleteAnnouncement(u, a.data);
  if (r.ok) refresh();
  return r;
}
