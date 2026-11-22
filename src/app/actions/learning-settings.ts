"use server";

import { revalidatePath } from "next/cache";
import { adminActor, fail } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { putUploadSettings } from "@/lib/learn-settings";
import { learningSettingsInput } from "@/lib/learn-validation";
import { can } from "@/lib/permissions";

/** Settings -> Learning (admin): upload limits and which file families are allowed. */
export async function saveLearningSettingsAction(input: unknown): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const actor = await adminActor();
  if (!actor || !can(actor, "settings:learning")) return fail("forbidden");
  const parsed = learningSettingsInput.safeParse(input);
  if (!parsed.success) return { ok: false, errors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "form", i.message])) };
  await putUploadSettings(parsed.data);
  await audit({ actorId: actor.id, action: "settings.learning", entityType: "Setting", entityId: "learning", metadata: parsed.data });
  revalidatePath("/", "layout");
  return { ok: true };
}
