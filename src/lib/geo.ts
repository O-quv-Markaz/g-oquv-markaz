export type GeofenceMode = "OFF" | "FLAG" | "ENFORCE";
export type LocationStatus = "VERIFIED" | "OUTSIDE" | "UNAVAILABLE" | "NOT_CHECKED";

export interface GeoConfig {
  mode: GeofenceMode;
  centerLat: number | null;
  centerLng: number | null;
  radiusMeters: number;
  maxAccuracyMeters: number;
}
/** What the phone reported. Coordinates are only used to compute a distance and are never stored. */
export interface GeoInput { lat?: number | null; lng?: number | null; accuracy?: number | null; denied?: boolean }

export interface GeoVerdict {
  status: LocationStatus;
  distanceMeters: number | null;
  /** whether the scan may be recorded */
  accept: boolean;
  /** FLAG mode: anything that is not VERIFIED waits for a teacher to confirm or reject */
  reviewStatus: "PENDING" | null;
  reason: "outside" | "unavailable" | "low_accuracy" | null;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in meters. */
export function haversineMeters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const hasCenter = (c: Pick<GeoConfig, "centerLat" | "centerLng">) =>
  typeof c.centerLat === "number" && typeof c.centerLng === "number" && Number.isFinite(c.centerLat) && Number.isFinite(c.centerLng);

const validPoint = (lat?: number | null, lng?: number | null): lat is number =>
  typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/**
 *  OFF      ignore location.
 *  FLAG     always accept (inside the time window); not VERIFIED -> reviewStatus PENDING.
 *  ENFORCE  accept only VERIFIED.
 * Without a configured center the mode behaves as OFF.
 */
export function evaluateLocation(cfg: GeoConfig, input: GeoInput): GeoVerdict {
  if (cfg.mode === "OFF" || !hasCenter(cfg)) return { status: "NOT_CHECKED", distanceMeters: null, accept: true, reviewStatus: null, reason: null };

  let status: LocationStatus;
  let distance: number | null = null;
  let reason: GeoVerdict["reason"] = null;

  if (input.denied || !validPoint(input.lat, input.lng)) {
    status = "UNAVAILABLE"; reason = "unavailable";
  } else {
    distance = Math.round(haversineMeters({ lat: cfg.centerLat!, lng: cfg.centerLng! }, { lat: input.lat as number, lng: input.lng as number }));
    if (typeof input.accuracy === "number" && Number.isFinite(input.accuracy) && input.accuracy > cfg.maxAccuracyMeters) {
      status = "UNAVAILABLE"; reason = "low_accuracy";
    } else if (distance > cfg.radiusMeters) {
      status = "OUTSIDE"; reason = "outside";
    } else status = "VERIFIED";
  }
  const verified = status === "VERIFIED";
  return {
    status, distanceMeters: distance, reason,
    accept: cfg.mode === "FLAG" ? true : verified,
    reviewStatus: cfg.mode === "FLAG" && !verified ? "PENDING" : null,
  };
}
