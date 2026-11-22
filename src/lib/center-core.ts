/** Center profile: validation, text sanitizing and the fallback to src/config/brand.ts. Pure (no database). */
import { z } from "zod";
import { brand } from "@/config/brand";

export const LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const LIMITS = { name: 60, tagline: 120, phone: 30, phones: 4, email: 120, address: 200, hours: 200, link: 300, about: 3000 } as const;

/** Strips tags and control characters, collapses blanks. Used for every free-text field. */
export function sanitizeText(s: string, multiline = false): string {
  const t = s.replace(/<[^>]*>/g, "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return (multiline ? t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n") : t.replace(/\s+/g, " ")).trim();
}
const text = (max: number, multiline = false) => z.string().max(max * 2).transform((s) => sanitizeText(s, multiline)).pipe(z.string().max(max, { error: "tooLong" }));
const link = z.string().max(LIMITS.link * 2).transform((s) => s.trim()).pipe(z.string().max(LIMITS.link, { error: "tooLong" })).refine((s) => s === "" || /^https?:\/\/[^\s<>"']+$/i.test(s), { error: "badLink" });
const phone = text(LIMITS.phone).refine((s) => /^[+\d][\d\s()\-]{4,}$/.test(s), { error: "badPhone" });

export const centerSchema = z.object({
  name: text(LIMITS.name).refine((s) => s.length >= 2, { error: "nameRequired" }),
  tagline: text(LIMITS.tagline),
  phones: z.array(z.string().max(60)).max(LIMITS.phones, { error: "tooMany" }).transform((a) => a.map((x) => sanitizeText(x)).filter(Boolean)).pipe(z.array(phone)),
  email: z.string().max(LIMITS.email * 2).transform((s) => s.trim()).refine((s) => s === "" || /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(s), { error: "badEmail" }).refine((s) => s.length <= LIMITS.email, { error: "tooLong" }),
  address: text(LIMITS.address),
  workingHours: text(LIMITS.hours),
  telegram: link, instagram: link, youtube: link, facebook: link, mapLink: link,
  mapLat: z.number({ error: "badCoord" }).min(-90, { error: "badCoord" }).max(90, { error: "badCoord" }).nullable(),
  mapLng: z.number({ error: "badCoord" }).min(-180, { error: "badCoord" }).max(180, { error: "badCoord" }).nullable(),
  aboutEn: text(LIMITS.about, true), aboutUz: text(LIMITS.about, true), aboutRu: text(LIMITS.about, true),
}).refine((v) => (v.mapLat === null) === (v.mapLng === null), { error: "badCoord", path: ["mapLat"] });
export type CenterInput = z.infer<typeof centerSchema>;

export interface CenterRow {
  name: string; tagline: string; logoPath: string | null; logoVersion: number; phones: string; email: string; address: string; workingHours: string;
  telegram: string; instagram: string; youtube: string; facebook: string; mapLink: string; mapLat: number | null; mapLng: number | null; aboutEn: string; aboutUz: string; aboutRu: string;
}
/** What every page and client component gets. Plain and serializable. */
export interface CenterProfile {
  name: string; tagline: string; domain: string; logoUrl: string | null; phones: string[]; email: string; telegram: string; instagram: string; youtube: string; facebook: string;
  workingHours: string; mapLink: string; mapLat: number | null; mapLng: number | null;
  address: { en: string; uz: string; ru: string }; about: { en: string; uz: string; ru: string };
}
export function parsePhones(raw: string): string[] { try { const v = JSON.parse(raw); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; } }

/** Saved values win; every empty field falls back to src/config/brand.ts. */
export function resolveCenter(row: CenterRow | null, centerCoords?: { lat: number | null; lng: number | null }): CenterProfile {
  const r = row;
  const phones = r ? parsePhones(r.phones) : [];
  const addr = r?.address.trim();
  return {
    name: r?.name.trim() || brand.name, tagline: r?.tagline.trim() || brand.tagline, domain: brand.domain,
    logoUrl: r?.logoPath ? `/api/brand/logo?v=${r.logoVersion}` : null,
    phones: phones.length ? phones : [brand.contact.phone],
    email: r?.email.trim() || brand.contact.email, telegram: r?.telegram.trim() || brand.contact.telegram,
    instagram: r?.instagram.trim() ?? "", youtube: r?.youtube.trim() ?? "", facebook: r?.facebook.trim() ?? "", workingHours: r?.workingHours.trim() ?? "",
    mapLink: r?.mapLink.trim() ?? "",
    mapLat: r?.mapLat ?? centerCoords?.lat ?? null, mapLng: r?.mapLng ?? centerCoords?.lng ?? null, // the attendance center point is the default map position
    address: { en: addr || brand.contact.address.en, uz: addr || brand.contact.address.uz, ru: addr || brand.contact.address.ru },
    about: { en: r?.aboutEn.trim() ?? "", uz: r?.aboutUz.trim() ?? "", ru: r?.aboutRu.trim() ?? "" },
  };
}
export const mapUrl = (c: Pick<CenterProfile, "mapLink" | "mapLat" | "mapLng">) => c.mapLink || (c.mapLat !== null && c.mapLng !== null ? `https://www.google.com/maps?q=${c.mapLat},${c.mapLng}` : "");
/** Field names (never values) that differ between two inputs, for the audit entry. */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return Object.keys(after).filter((k) => JSON.stringify(before[k] ?? null) !== JSON.stringify(after[k] ?? null));
}
