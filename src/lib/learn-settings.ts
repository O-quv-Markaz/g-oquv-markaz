import "server-only";
import { db } from "./db";
import { UPLOAD_DEFAULTS, type UploadSettings } from "./learn-core";

const KEYS = ["uploadDocMb", "uploadImageMb", "allowPdf", "allowDocuments", "allowAudio", "allowImages"] as const;

/** Settings -> Learning: upload limits and allowed file families (defaults: 50 MB documents / audio, 5 MB images, everything on). */
export async function getUploadSettings(): Promise<UploadSettings> {
  const rows = await db.setting.findMany({ where: { key: { in: [...KEYS] } } });
  const m = new Map(rows.map((r) => [r.key, r.value]));
  const num = (k: string, d: number, lo: number, hi: number) => { const n = Number(m.get(k)); return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n) : d; };
  const flag = (k: string, d: boolean) => (m.has(k) ? m.get(k) !== "false" : d);
  return {
    docMb: num("uploadDocMb", UPLOAD_DEFAULTS.docMb, 1, 500), imageMb: num("uploadImageMb", UPLOAD_DEFAULTS.imageMb, 1, 25),
    allowPdf: flag("allowPdf", true), allowDocuments: flag("allowDocuments", true), allowAudio: flag("allowAudio", true), allowImages: flag("allowImages", true),
  };
}
export async function putUploadSettings(s: UploadSettings) {
  const data: Record<string, string> = { uploadDocMb: String(s.docMb), uploadImageMb: String(s.imageMb), allowPdf: String(s.allowPdf), allowDocuments: String(s.allowDocuments), allowAudio: String(s.allowAudio), allowImages: String(s.allowImages) };
  await db.$transaction(Object.entries(data).map(([key, value]) => db.setting.upsert({ where: { key }, create: { key, value }, update: { value } })));
}
