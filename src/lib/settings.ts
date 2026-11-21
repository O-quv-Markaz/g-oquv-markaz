import "server-only";
import { db } from "./db";
import type { GeofenceMode } from "./geo";
import type { QrMode } from "./qr";
import { DEFAULT_WINDOWS, type AttendanceWindows } from "./schedule";
import type { CheckOutPolicy } from "./attendance-core";

export interface AttendanceSettings {
  qrMode: QrMode;
  centerQrVersion: number;
  qrRotationSeconds: number;
  geofenceMode: GeofenceMode;
  centerLat: number | null;
  centerLng: number | null;
  geofenceRadiusMeters: number;
  maxGpsAccuracyMeters: number;
  /** defaults offered when a new group is created */
  defaultWindows: AttendanceWindows;
  defaultCheckOutPolicy: CheckOutPolicy;
}

export const SETTING_DEFAULTS: AttendanceSettings = {
  qrMode: "STATIC", centerQrVersion: 1, qrRotationSeconds: 30, geofenceMode: "FLAG",
  centerLat: null, centerLng: null, geofenceRadiusMeters: 200, maxGpsAccuracyMeters: 150,
  defaultWindows: DEFAULT_WINDOWS, defaultCheckOutPolicy: "REQUIRED",
};

const num = (v: string | undefined, d: number) => { const n = v === undefined ? NaN : Number(v); return Number.isFinite(n) ? n : d; };
const optNum = (v: string | undefined) => { if (v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

export async function getSettings(): Promise<AttendanceSettings> {
  const rows = await db.setting.findMany();
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const d = SETTING_DEFAULTS;
  return {
    qrMode: m.get("qrMode") === "ROTATING" ? "ROTATING" : "STATIC",
    centerQrVersion: Math.max(1, Math.round(num(m.get("centerQrVersion"), d.centerQrVersion))),
    qrRotationSeconds: Math.min(300, Math.max(10, Math.round(num(m.get("qrRotationSeconds"), d.qrRotationSeconds)))),
    geofenceMode: (["OFF", "FLAG", "ENFORCE"] as const).find((x) => x === m.get("geofenceMode")) ?? d.geofenceMode,
    centerLat: optNum(m.get("centerLat")),
    centerLng: optNum(m.get("centerLng")),
    geofenceRadiusMeters: num(m.get("geofenceRadiusMeters"), d.geofenceRadiusMeters),
    maxGpsAccuracyMeters: num(m.get("maxGpsAccuracyMeters"), d.maxGpsAccuracyMeters),
    defaultWindows: {
      checkInOpensMinutesBefore: num(m.get("defaultCheckInOpensMinutesBefore"), d.defaultWindows.checkInOpensMinutesBefore),
      checkInClosesMinutesAfter: num(m.get("defaultCheckInClosesMinutesAfter"), d.defaultWindows.checkInClosesMinutesAfter),
      checkOutOpensMinutesBefore: num(m.get("defaultCheckOutOpensMinutesBefore"), d.defaultWindows.checkOutOpensMinutesBefore),
      checkOutClosesMinutesAfter: num(m.get("defaultCheckOutClosesMinutesAfter"), d.defaultWindows.checkOutClosesMinutesAfter),
    },
    defaultCheckOutPolicy: m.get("defaultCheckOutPolicy") === "FLAG_ONLY" ? "FLAG_ONLY" : "REQUIRED",
  };
}

/** Writes raw key/value pairs (null removes the key). Callers validate. */
export async function putSettings(values: Record<string, string | number | null>) {
  await db.$transaction(
    Object.entries(values).map(([key, v]) =>
      v === null
        ? db.setting.deleteMany({ where: { key } })
        : db.setting.upsert({ where: { key }, create: { key, value: String(v) }, update: { value: String(v) } }),
    ),
  );
}
