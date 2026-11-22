import { describe, expect, it } from "vitest";
import { brand } from "@/config/brand";
import { centerSchema, changedFields, mapUrl, resolveCenter, sanitizeText, type CenterRow } from "./center-core";

const valid = { name: "Nur Academy", tagline: "Learn well", phones: ["+998 90 123 45 67"], email: "a@b.uz", address: "Baxmal", workingHours: "9-18", telegram: "https://t.me/nur", instagram: "", youtube: "", facebook: "", mapLink: "", mapLat: null, mapLng: null, aboutEn: "About", aboutUz: "Haqida", aboutRu: "О нас" };
const row = (o: Partial<CenterRow> = {}): CenterRow => ({ name: "", tagline: "", logoPath: null, logoVersion: 0, phones: "[]", email: "", address: "", workingHours: "", telegram: "", instagram: "", youtube: "", facebook: "", mapLink: "", mapLat: null, mapLng: null, aboutEn: "", aboutUz: "", aboutRu: "", ...o });

describe("center profile validation", () => {
  it("accepts a valid profile and sanitizes text", () => {
    const r = centerSchema.safeParse({ ...valid, name: "  <b>Nur</b>   Academy ", aboutEn: "Line1\n\n\n\nLine2 <script>x</script>" });
    expect(r.success && r.data.name).toBe("Nur Academy");
    expect(r.success && r.data.aboutEn).toBe("Line1\n\nLine2 x");
  });
  it("name is required (2+ characters) and length limited", () => {
    expect(centerSchema.safeParse({ ...valid, name: " " }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, name: "A" }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, name: "x".repeat(61) }).success).toBe(false);
  });
  it("links must be http(s)", () => {
    for (const bad of ["javascript:alert(1)", "ftp://x.uz", "t.me/nur", "https://a b.uz", "data:text/html,x"]) expect(centerSchema.safeParse({ ...valid, telegram: bad }).success, bad).toBe(false);
    for (const ok of ["", "http://x.uz/a?b=1", "https://t.me/nur"]) expect(centerSchema.safeParse({ ...valid, instagram: ok }).success, ok).toBe(true);
    expect(centerSchema.safeParse({ ...valid, mapLink: "javascript:1" }).success).toBe(false);
  });
  it("phones (max 4, valid), e-mail and coordinates", () => {
    expect(centerSchema.safeParse({ ...valid, phones: ["1", "2", "3", "4", "5"].map((n) => `+99890000000${n}`) }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, phones: ["abc"] }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, phones: ["", "+998901234567"] }).success).toBe(true);
    expect(centerSchema.safeParse({ ...valid, email: "nope" }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, mapLat: 40.1, mapLng: 67.9 }).success).toBe(true);
    expect(centerSchema.safeParse({ ...valid, mapLat: 91, mapLng: 67.9 }).success).toBe(false);
    expect(centerSchema.safeParse({ ...valid, mapLat: 40.1, mapLng: null }).success).toBe(false);
  });
  it("sanitizeText removes tags and control characters", () => { expect(sanitizeText("a\u0000<i>b</i>\u0007  c")).toBe("ab c"); });
});

describe("fallback to brand.ts", () => {
  it("no row: everything comes from brand.ts, no logo", () => {
    const c = resolveCenter(null);
    expect(c).toMatchObject({ name: brand.name, tagline: brand.tagline, logoUrl: null, email: brand.contact.email, telegram: brand.contact.telegram, phones: [brand.contact.phone] });
    expect(c.address.uz).toBe(brand.contact.address.uz);
  });
  it("empty fields fall back individually, saved values win", () => {
    const c = resolveCenter(row({ name: "Nur", phones: JSON.stringify(["+998901112233"]), logoPath: "brand/x.webp", logoVersion: 3, address: "Somewhere" }));
    expect(c).toMatchObject({ name: "Nur", tagline: brand.tagline, logoUrl: "/api/brand/logo?v=3", phones: ["+998901112233"] });
    expect(c.address.en).toBe("Somewhere"); expect(c.address.ru).toBe("Somewhere");
  });
  it("map: saved coordinates, else the attendance center point; link wins", () => {
    expect(resolveCenter(null, { lat: 40.2, lng: 67.8 })).toMatchObject({ mapLat: 40.2, mapLng: 67.8 });
    expect(resolveCenter(row({ mapLat: 1, mapLng: 2 }), { lat: 40.2, lng: 67.8 })).toMatchObject({ mapLat: 1, mapLng: 2 });
    expect(mapUrl({ mapLink: "https://m.example/x", mapLat: 1, mapLng: 2 })).toBe("https://m.example/x");
    expect(mapUrl({ mapLink: "", mapLat: 1, mapLng: 2 })).toContain("1,2");
    expect(mapUrl({ mapLink: "", mapLat: null, mapLng: null })).toBe("");
  });
  it("changedFields lists keys only", () => { expect(changedFields({ a: 1, b: [1] }, { a: 1, b: [1, 2], c: "x" })).toEqual(["b", "c"]); });
});
