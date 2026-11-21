"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminActor, fail } from "@/lib/action-utils";
import { audit } from "@/lib/audit";
import { can } from "@/lib/permissions";
import { getSettings, putSettings } from "@/lib/settings";

type Result = { ok: true; version?: number } | { ok: false; errors: Record<string, string> };

const int = (min: number, max: number, key: string) => z.number({ error: key }).int(key).min(min, key).max(max, key);
const coord = (min: number, max: number) => z.number().min(min, "coordInvalid").max(max, "coordInvalid").nullable();

const schema = z.object({
  qrMode: z.enum(["STATIC", "ROTATING"]),
  qrRotationSeconds: int(10, 300, "rotationInvalid"),
  geofenceMode: z.enum(["OFF", "FLAG", "ENFORCE"]),
  geofenceRadiusMeters: int(20, 5000, "radiusInvalid"),
  maxGpsAccuracyMeters: int(20, 1000, "accuracyInvalid"),
  centerLat: coord(-90, 90),
  centerLng: coord(-180, 180),
  defaultCheckInOpensMinutesBefore: int(0, 180, "minutesInvalid"),
  defaultCheckInClosesMinutesAfter: int(0, 180, "minutesInvalid"),
  defaultCheckOutOpensMinutesBefore: int(0, 180, "minutesInvalid"),
  defaultCheckOutClosesMinutesAfter: int(0, 180, "minutesInvalid"),
  defaultCheckOutPolicy: z.enum(["REQUIRED", "FLAG_ONLY"]),
}).refine((v) => (v.centerLat === null) === (v.centerLng === null), { path: ["centerLat"], message: "coordBoth" });

/** Admin only: QR mode, rotation, geofence and the defaults for new groups. */
export async function saveAttendanceSettingsAction(input: unknown): Promise<Result> {
  const actor = await adminActor();
  if (!actor || !can(actor, "settings:attendance")) return fail("forbidden");
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, errors: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join(".") || "form", i.message])) };
  const d = parsed.data;
  const before = await getSettings();
  await putSettings({ ...d });
  const changed = [
    d.qrMode !== before.qrMode && "qrMode", d.qrRotationSeconds !== before.qrRotationSeconds && "qrRotationSeconds",
    d.geofenceMode !== before.geofenceMode && "geofenceMode", d.geofenceRadiusMeters !== before.geofenceRadiusMeters && "geofenceRadiusMeters",
    d.maxGpsAccuracyMeters !== before.maxGpsAccuracyMeters && "maxGpsAccuracyMeters", (d.centerLat !== before.centerLat || d.centerLng !== before.centerLng) && "center",
  ].filter(Boolean);
  await audit({ actorId: actor.id, action: "settings.attendance", entityType: "Setting", entityId: "attendance", metadata: { changed, qrMode: d.qrMode, geofenceMode: d.geofenceMode } });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** Admin only: a new version instantly invalidates every printed or displayed QR. */
export async function regenerateQrAction(): Promise<Result> {
  const actor = await adminActor();
  if (!actor || !can(actor, "qr:manage")) return fail("forbidden");
  const s = await getSettings();
  const version = s.centerQrVersion + 1;
  await putSettings({ centerQrVersion: version });
  await audit({ actorId: actor.id, action: "qr.regenerate", entityType: "Setting", entityId: "centerQr", metadata: { version } });
  revalidatePath("/", "layout");
  return { ok: true, version };
}

/** Admin only: quick STATIC / ROTATING switch from the QR page. */
export async function setQrModeAction(mode: "STATIC" | "ROTATING"): Promise<Result> {
  const actor = await adminActor();
  if (!actor || !can(actor, "qr:manage")) return fail("forbidden");
  if (mode !== "STATIC" && mode !== "ROTATING") return fail("invalid");
  const s = await getSettings();
  if (s.qrMode === mode) return { ok: true };
  await putSettings({ qrMode: mode });
  await audit({ actorId: actor.id, action: "qr.mode", entityType: "Setting", entityId: "centerQr", metadata: { from: s.qrMode, to: mode } });
  revalidatePath("/", "layout");
  return { ok: true };
}
