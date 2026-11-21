import { describe, expect, it } from "vitest";
import { evaluateLocation, haversineMeters, type GeoConfig } from "./geo";

const CENTER = { lat: 40.0725, lng: 67.9381 };
const cfg = (mode: GeoConfig["mode"], over: Partial<GeoConfig> = {}): GeoConfig => ({ mode, centerLat: CENTER.lat, centerLng: CENTER.lng, radiusMeters: 200, maxAccuracyMeters: 150, ...over });
// ~0.001 degrees of latitude is about 111 m
const at = (dLat: number, accuracy = 20) => ({ lat: CENTER.lat + dLat, lng: CENTER.lng, accuracy });

describe("haversine", () => {
  it("is zero for the same point and symmetric", () => {
    expect(haversineMeters(CENTER, CENTER)).toBe(0);
    const a = { lat: 41.31, lng: 69.24 }, b = { lat: 39.65, lng: 66.96 };
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });
  it("matches known distances", () => {
    expect(haversineMeters({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(111_195, -2);
    expect(haversineMeters({ lat: 41.2995, lng: 69.2401 }, { lat: 39.6542, lng: 66.9597 })).toBeGreaterThan(260_000); // Tashkent -> Samarkand ~ 270 km
    expect(haversineMeters({ lat: 41.2995, lng: 69.2401 }, { lat: 39.6542, lng: 66.9597 })).toBeLessThan(280_000);
  });
});

describe("OFF mode / missing center", () => {
  it("ignores location completely", () => {
    for (const input of [at(0), at(1), { denied: true }, {}]) {
      expect(evaluateLocation(cfg("OFF"), input)).toEqual({ status: "NOT_CHECKED", distanceMeters: null, accept: true, reviewStatus: null, reason: null });
    }
  });
  it("behaves as OFF when no center is configured, even in FLAG or ENFORCE", () => {
    for (const mode of ["FLAG", "ENFORCE"] as const) {
      const v = evaluateLocation(cfg(mode, { centerLat: null, centerLng: null }), at(1));
      expect(v.status).toBe("NOT_CHECKED"); expect(v.accept).toBe(true); expect(v.reviewStatus).toBeNull();
    }
  });
});

describe("FLAG mode: always accept, flag what cannot be verified", () => {
  it("inside the radius is VERIFIED with no review", () => {
    const v = evaluateLocation(cfg("FLAG"), at(0.0005));
    expect(v).toMatchObject({ status: "VERIFIED", accept: true, reviewStatus: null, reason: null });
    expect(v.distanceMeters).toBeGreaterThan(40); expect(v.distanceMeters).toBeLessThan(70);
  });
  it("outside the radius is OUTSIDE + PENDING but accepted", () => {
    const v = evaluateLocation(cfg("FLAG"), at(0.01));
    expect(v).toMatchObject({ status: "OUTSIDE", accept: true, reviewStatus: "PENDING", reason: "outside" });
    expect(v.distanceMeters).toBeGreaterThan(1000);
  });
  it("poor accuracy is UNAVAILABLE + PENDING (distance still computed)", () => {
    const v = evaluateLocation(cfg("FLAG"), at(0.0002, 400));
    expect(v).toMatchObject({ status: "UNAVAILABLE", accept: true, reviewStatus: "PENDING", reason: "low_accuracy" });
    expect(v.distanceMeters).not.toBeNull();
  });
  it("denied or missing position is UNAVAILABLE + PENDING", () => {
    for (const input of [{ denied: true }, {}, { lat: null, lng: null }, { lat: NaN, lng: 1 }, { lat: 91, lng: 0 }]) {
      expect(evaluateLocation(cfg("FLAG"), input)).toMatchObject({ status: "UNAVAILABLE", accept: true, reviewStatus: "PENDING", distanceMeters: null });
    }
  });
});

describe("ENFORCE mode: only verified positions pass", () => {
  it("accepts inside the radius", () => expect(evaluateLocation(cfg("ENFORCE"), at(0.0005))).toMatchObject({ status: "VERIFIED", accept: true, reviewStatus: null }));
  it("rejects outside, low accuracy and unavailable, without queueing a review", () => {
    expect(evaluateLocation(cfg("ENFORCE"), at(0.01))).toMatchObject({ status: "OUTSIDE", accept: false, reviewStatus: null, reason: "outside" });
    expect(evaluateLocation(cfg("ENFORCE"), at(0, 999))).toMatchObject({ status: "UNAVAILABLE", accept: false, reason: "low_accuracy" });
    expect(evaluateLocation(cfg("ENFORCE"), { denied: true })).toMatchObject({ status: "UNAVAILABLE", accept: false, reason: "unavailable" });
  });
  it("radius and accuracy limits are inclusive", () => {
    const edge = evaluateLocation(cfg("ENFORCE", { radiusMeters: 1000 }), at(0.0089)); // ~990 m
    expect(edge.status).toBe("VERIFIED");
    expect(evaluateLocation(cfg("ENFORCE"), at(0, 150)).status).toBe("VERIFIED");
    expect(evaluateLocation(cfg("ENFORCE"), at(0, 150.1)).status).toBe("UNAVAILABLE");
  });
});
