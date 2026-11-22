"use server";

import { revalidatePath } from "next/cache";
import { adminActor } from "@/lib/action-utils";
import { saveCenterProfile } from "@/lib/center-profile";
import { can } from "@/lib/permissions";

export async function saveCenterAction(input: unknown) {
  const u = await adminActor();
  if (!u || !can(u, "center:manage")) return { ok: false as const, errors: { form: "forbidden" } };
  const r = await saveCenterProfile(u.id, input);
  if (r.ok) revalidatePath("/", "layout");
  return r;
}
