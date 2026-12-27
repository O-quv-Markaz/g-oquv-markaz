"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor } from "@/lib/action-utils";
import { addParent, disconnectParent, reconnectParent, resetParentPassword, type ParentErr } from "@/lib/parent-db";

const id = z.string().min(1).max(64);
const refresh = () => revalidatePath("/", "layout");
const deny = { ok: false, code: "forbidden" } as const satisfies ParentErr;

/** Admin only (a parent can never connect themselves to a child). Authorized again inside the loaders with can("parent:manage"). */
export async function addParentAction(studentId: string, input: unknown) {
  const actor = await adminActor();
  if (!actor || !id.safeParse(studentId).success) return deny;
  const r = await addParent(actor, studentId, input);
  if (r.ok) refresh();
  return r;
}
export async function disconnectParentAction(linkId: string) {
  const actor = await adminActor();
  if (!actor || !id.safeParse(linkId).success) return deny;
  const r = await disconnectParent(actor, linkId);
  if (r.ok) refresh();
  return r;
}
export async function reconnectParentAction(linkId: string) {
  const actor = await adminActor();
  if (!actor || !id.safeParse(linkId).success) return deny;
  const r = await reconnectParent(actor, linkId);
  if (r.ok) refresh();
  return r;
}
export async function resetParentPasswordAction(parentId: string) {
  const actor = await adminActor();
  if (!actor || !id.safeParse(parentId).success) return deny;
  return resetParentPassword(actor, parentId);
}
