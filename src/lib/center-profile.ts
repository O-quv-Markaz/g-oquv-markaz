import "server-only";
import { randomUUID } from "node:crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import sharp from "sharp";
import { audit } from "./audit";
import { LOGO_MAX_BYTES, centerSchema, changedFields, parsePhones, resolveCenter, type CenterInput, type CenterProfile, type CenterRow } from "./center-core";
import { db } from "./db";
import { sniffImage } from "./images";
import { getSettings } from "./settings";
import { storage } from "./storage";

export const CENTER_TAG = "center";
/**
 * The center profile with the brand.ts fallback. Cached in Next's data cache under the "center" tag (plus a 1 h safety net), so the
 * public landing page is served from the cache and does not hit the database on every request. Saving the profile calls
 * invalidateCenterProfile(), which revalidates the tag: the landing page and every cached render rebuild with the new name and logo immediately.
 */
const loadCenter = unstable_cache(async (): Promise<CenterProfile> => {
  const [row, s] = await Promise.all([db.centerProfile.findUnique({ where: { id: "main" } }), getSettings()]);
  return resolveCenter(row as CenterRow | null, { lat: s.centerLat, lng: s.centerLng });
}, ["center-profile"], { tags: [CENTER_TAG], revalidate: 3600 });

export async function getCenterProfile(): Promise<CenterProfile> {
  try { return await loadCenter(); } catch { return resolveCenter(null); } // e.g. no database during a build: the defaults, never cached
}
/** Drops the cached profile everywhere (called after every save). Outside a Next request (scripts, tests) there is nothing to drop. */
export function invalidateCenterProfile() {
  try { revalidateTag(CENTER_TAG); } catch { /* not running inside Next */ }
}
/** Raw saved values for the editor form. */
export async function getCenterForm(): Promise<CenterInput & { logoUrl: string | null }> {
  const r = await db.centerProfile.findUnique({ where: { id: "main" } });
  const c = await getCenterProfile();
  return { name: r?.name ?? "", tagline: r?.tagline ?? "", phones: r ? parsePhones(r.phones) : [], email: r?.email ?? "", address: r?.address ?? "", workingHours: r?.workingHours ?? "", telegram: r?.telegram ?? "", instagram: r?.instagram ?? "", youtube: r?.youtube ?? "", facebook: r?.facebook ?? "", mapLink: r?.mapLink ?? "", mapLat: r?.mapLat ?? null, mapLng: r?.mapLng ?? null, aboutEn: r?.aboutEn ?? "", aboutUz: r?.aboutUz ?? "", aboutRu: r?.aboutRu ?? "", logoUrl: c.logoUrl };
}

export async function saveCenterProfile(actorId: string, input: unknown): Promise<{ ok: true } | { ok: false; errors: Record<string, string> }> {
  const p = centerSchema.safeParse(input);
  if (!p.success) return { ok: false, errors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0] ?? "form"), i.message])) };
  const before = await getCenterForm();
  const d = p.data;
  const data = { ...d, phones: JSON.stringify(d.phones) };
  await db.$transaction(async (tx) => {
    await tx.centerProfile.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
    const { logoUrl: _l, ...prev } = before;
    await audit({ actorId, action: "center.update", entityType: "CenterProfile", entityId: "main", metadata: { fields: changedFields(prev, d), name: d.name !== before.name ? { from: before.name, to: d.name } : undefined } }, tx);
  });
  invalidateCenterProfile();
  return { ok: true };
}

/** Logo: PNG / JPG / WebP only (real type from the bytes, never SVG), max 2 MB, resized with sharp, stored as WebP. */
export async function saveLogo(actorId: string, file: Buffer): Promise<{ ok: true } | { ok: false; error: "tooLarge" | "badType" }> {
  if (file.length > LOGO_MAX_BYTES) return { ok: false, error: "tooLarge" };
  if (!sniffImage(file)) return { ok: false, error: "badType" };
  let out: Buffer;
  try { out = await sharp(file, { limitInputPixels: 40_000_000 }).rotate().resize(512, 512, { fit: "inside", withoutEnlargement: true }).webp({ quality: 88 }).toBuffer(); } catch { return { ok: false, error: "badType" }; }
  const key = `brand/${randomUUID()}.webp`;
  await storage.put(key, out);
  const old = await db.centerProfile.findUnique({ where: { id: "main" }, select: { logoPath: true, logoVersion: true } });
  await db.$transaction(async (tx) => {
    await tx.centerProfile.upsert({ where: { id: "main" }, create: { id: "main", logoPath: key, logoVersion: 1 }, update: { logoPath: key, logoVersion: { increment: 1 } } });
    await audit({ actorId, action: "center.logo.set", entityType: "CenterProfile", entityId: "main" }, tx);
  });
  if (old?.logoPath) await storage.delete(old.logoPath);
  invalidateCenterProfile();
  return { ok: true };
}
export async function removeLogo(actorId: string) {
  const old = await db.centerProfile.findUnique({ where: { id: "main" }, select: { logoPath: true } });
  if (!old?.logoPath) return;
  await db.$transaction(async (tx) => {
    await tx.centerProfile.update({ where: { id: "main" }, data: { logoPath: null, logoVersion: { increment: 1 } } });
    await audit({ actorId, action: "center.logo.remove", entityType: "CenterProfile", entityId: "main" }, tx);
  });
  await storage.delete(old.logoPath);
  invalidateCenterProfile();
}
