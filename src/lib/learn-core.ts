/**
 * Pure rules of the learning area and the materials library (no database, no clock, no Node APIs): enums, the versioned
 * lesson-block schema, embed allowlist, file-type detection by magic bytes, file-name sanitizing, markdown link / image
 * rules, search text, progress, the study streak and the heartbeat caps. Dates are center-local "YYYY-MM-DD" strings.
 */
import { z } from "zod";
import { addDays, diffDays } from "./billing-core";
import { normalizeSearch } from "./search";

// ---------- enums (strings in the database, validated here) ----------
export const COURSE_STATUS = ["DRAFT", "PUBLISHED", "ARCHIVED"] as const;
export const LESSON_STATUS = ["DRAFT", "PUBLISHED"] as const;
export const VISIBILITY = ["ALL", "GROUPS"] as const;
export const MATERIAL_TYPES = ["PDF", "DOCUMENT", "AUDIO", "IMAGE", "VIDEO_LINK", "LINK"] as const;
export const MATERIAL_CATEGORIES = ["TEXTBOOK", "GUIDE", "WORKSHEET", "AUDIO", "VIDEO", "OTHER"] as const;
export const MATERIAL_SKILLS = ["GRAMMAR", "VOCABULARY", "LISTENING", "SPEAKING", "READING", "WRITING", "EXAM_PREP", "GENERAL"] as const;
export const CONTENT_LEVELS = ["A1", "A2", "B1", "B2", "C1"] as const;
export const CONTENT_LANGUAGES = ["EN", "UZ", "RU"] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];
export type Visibility = (typeof VISIBILITY)[number];

/** searchText: the same portable key as User.nameSearch (lowercase, unified apostrophes, single spaces). */
export const searchTextOf = (...parts: (string | null | undefined)[]) => normalizeSearch(parts.filter(Boolean).join(" ")).slice(0, 2000);

// ---------- lesson blocks (versioned) ----------
export const LESSON_BLOCKS_VERSION = 1;
const id = z.string().min(1).max(40);
const video = z.string().max(300).refine((u) => toEmbedUrl(u) !== null, { error: "videoUrlInvalid" });
export const blockSchema = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("text"), markdown: z.string().max(20_000) }),
  z.object({ id, type: z.literal("callout"), markdown: z.string().max(4_000) }),
  z.object({ id, type: z.literal("video"), url: video }),
  z.object({ id, type: z.literal("audio"), materialId: z.string().min(1).max(40) }),
  z.object({ id, type: z.literal("attachments"), materialIds: z.array(z.string().min(1).max(40)).max(20) }),
  z.object({ id, type: z.literal("vocabulary") }), // the rows live in VocabularyItem; the block only marks where they appear
]);
export type Block = z.infer<typeof blockSchema>;
export const lessonBlocksSchema = z.object({ v: z.literal(LESSON_BLOCKS_VERSION), blocks: z.array(blockSchema).max(100) });
export type LessonBlocks = z.infer<typeof lessonBlocksSchema>;
export const EMPTY_BLOCKS: LessonBlocks = { v: 1, blocks: [] };

/** Reads the stored JSON; anything invalid or from an unknown version becomes an empty lesson instead of a crash. */
export function parseBlocks(raw: string | null | undefined): LessonBlocks {
  try { const r = lessonBlocksSchema.safeParse(JSON.parse(raw ?? "")); return r.success ? r.data : EMPTY_BLOCKS; } catch { return EMPTY_BLOCKS; }
}
export const stringifyBlocks = (b: LessonBlocks) => JSON.stringify(lessonBlocksSchema.parse(b));
/** Text and "Key points" blocks with no real text: hidden from students, flagged to the teacher. */
export const isEmptyTextBlock = (b: Block) => (b.type === "text" || b.type === "callout") && b.markdown.trim() === "";
/** Ids of library materials referenced by a lesson (audio + attachments). */
export function materialRefs(b: LessonBlocks): string[] {
  const ids = new Set<string>();
  for (const x of b.blocks) { if (x.type === "audio") ids.add(x.materialId); if (x.type === "attachments") x.materialIds.forEach((m) => ids.add(m)); }
  return [...ids];
}

// ---------- embeds: YouTube (no-cookie) and Vimeo only ----------
const YT_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtube-nocookie.com", "youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);
/** A pasted video URL -> a safe embed URL, or null when it is anything else (other hosts, http, javascript:, lookalike hosts...). */
export function toEmbedUrl(input: string): { provider: "youtube" | "vimeo"; url: string } | null {
  let u: URL;
  try { u = new URL(input.trim()); } catch { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const host = u.hostname.toLowerCase();
  if (YT_HOSTS.has(host)) {
    let vid: string | null = null;
    if (host === "youtu.be") vid = u.pathname.split("/")[1] ?? null;
    else if (u.pathname === "/watch") vid = u.searchParams.get("v");
    else { const m = /^\/(?:embed|shorts|live|v)\/([\w-]{11})$/.exec(u.pathname); vid = m?.[1] ?? null; }
    return vid && /^[\w-]{11}$/.test(vid) ? { provider: "youtube", url: `https://www.youtube-nocookie.com/embed/${vid}` } : null;
  }
  if (VIMEO_HOSTS.has(host)) {
    const m = /^\/(?:video\/|channels\/[\w-]+\/|groups\/[\w-]+\/videos\/)?(\d{5,12})$/.exec(u.pathname);
    return m ? { provider: "vimeo", url: `https://player.vimeo.com/video/${m[1]}` } : null;
  }
  return null;
}

/** A plain LINK material: http(s) only. */
export function toSafeLink(input: string): string | null {
  try { const u = new URL(input.trim()); return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? u.toString() : null; } catch { return null; }
}

// ---------- markdown: links and images ----------
/** Markdown links: http(s), mailto and in-site relative links; never javascript:, data: ... */
export function isSafeMarkdownHref(href: string): boolean {
  if (href.startsWith("/") && !href.startsWith("//")) return true;
  if (href.startsWith("#")) return true;
  try { const u = new URL(href); return ["https:", "http:", "mailto:"].includes(u.protocol); } catch { return false; }
}
export const MEDIA_PREFIX = "/api/media/";
/** Markdown images are allowed from our own storage only (no tracking pixels, no remote content). */
export const isOwnImage = (src: string) => src.startsWith(MEDIA_PREFIX) && /^\/api\/media\/[\w-]+\/[\w-]+\.webp$/.test(src);

// ---------- file validation by magic bytes ----------
export type FileKind = "PDF" | "DOCUMENT" | "AUDIO" | "IMAGE";
export interface Detected { ok: true; kind: FileKind; ext: string; mime: string }
export type DetectResult = Detected | { ok: false; reason: "unsupported" | "mismatch" | "empty" };
const EXT_KIND: Record<string, FileKind> = { pdf: "PDF", doc: "DOCUMENT", docx: "DOCUMENT", ppt: "DOCUMENT", pptx: "DOCUMENT", xls: "DOCUMENT", xlsx: "DOCUMENT", mp3: "AUDIO", m4a: "AUDIO", wav: "AUDIO", ogg: "AUDIO", jpg: "IMAGE", jpeg: "IMAGE", png: "IMAGE", webp: "IMAGE" };
const MIME: Record<string, string> = {
  pdf: "application/pdf", doc: "application/msword", ppt: "application/vnd.ms-powerpoint", xls: "application/vnd.ms-excel",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", ogg: "audio/ogg", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp",
};
const at = (b: Uint8Array, off: number, s: string) => s.length + off <= b.length && [...s].every((c, i) => b[off + i] === c.charCodeAt(0));
const hex = (b: Uint8Array, h: number[], off = 0) => h.every((x, i) => b[off + i] === x);
export const kindOfExt = (ext: string): FileKind | null => EXT_KIND[ext] ?? null;
export const mimeOfExt = (ext: string): string | null => MIME[ext] ?? null;
/** `m/<userId>/<32 hex>.<ext>`: the only shape of a stored upload key. */
export const UPLOAD_KEY = /^m\/([\w-]+)\/([a-f0-9]{32})\.(pdf|docx?|pptx?|xlsx?|mp3|m4a|wav|ogg|webp)$/;
export const extOf = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? "");
const latin1 = (b: Uint8Array) => { let s = ""; for (let i = 0; i < Math.min(b.length, 4096); i++) s += String.fromCharCode(b[i]!); return s; };

/** The real format of the first bytes, independent of the name; the extension must belong to that format. */
export function detectFile(head: Uint8Array, fileName: string): DetectResult {
  if (head.length < 4) return { ok: false, reason: "empty" };
  const ext = extOf(fileName);
  if (!EXT_KIND[ext]) return { ok: false, reason: "unsupported" };
  let family: string[] | null = null;
  if (latin1(head.subarray(0, 1024)).includes("%PDF-")) family = ["pdf"];
  else if (hex(head, [0x50, 0x4b, 0x03, 0x04])) {
    const s = latin1(head);
    if (s.includes("word/")) family = ["docx"]; else if (s.includes("ppt/")) family = ["pptx"]; else if (s.includes("xl/")) family = ["xlsx"];
    else if (s.includes("[Content_Types].xml")) family = ["docx", "pptx", "xlsx"];
  } else if (hex(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) family = ["doc", "ppt", "xls"];
  else if (at(head, 0, "ID3") || (head[0] === 0xff && (head[1]! & 0xe0) === 0xe0)) family = ["mp3"];
  else if (at(head, 4, "ftyp")) family = ["m4a"];
  else if (at(head, 0, "RIFF") && at(head, 8, "WAVE")) family = ["wav"];
  else if (at(head, 0, "OggS")) family = ["ogg"];
  else if (hex(head, [0xff, 0xd8, 0xff])) family = ["jpg", "jpeg"];
  else if (hex(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) family = ["png"];
  else if (at(head, 0, "RIFF") && at(head, 8, "WEBP")) family = ["webp"];
  if (!family) return { ok: false, reason: "unsupported" };
  if (!family.includes(ext)) return { ok: false, reason: "mismatch" };
  return { ok: true, kind: EXT_KIND[ext]!, ext, mime: MIME[ext]! };
}

/** Display name only (never used as a storage path): no directories, no control characters, no odd whitespace, max 120 chars. */
export function sanitizeFileName(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const clean = base.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"|?*‪-‮]/g, "").replace(/\s+/g, " ").replace(/^\.+/, "").trim();
  const ext = extOf(clean);
  const stem = ext ? clean.slice(0, -(ext.length + 1)) : clean;
  const out = (stem.slice(0, 110).trim() || "file") + (ext ? `.${ext}` : "");
  return out;
}

// ---------- upload limits and allowed types (Settings -> Learning) ----------
export interface UploadSettings { docMb: number; imageMb: number; allowPdf: boolean; allowDocuments: boolean; allowAudio: boolean; allowImages: boolean }
export const UPLOAD_DEFAULTS: UploadSettings = { docMb: 50, imageMb: 5, allowPdf: true, allowDocuments: true, allowAudio: true, allowImages: true };
export const maxBytesFor = (kind: FileKind, s: UploadSettings) => (kind === "IMAGE" ? s.imageMb : s.docMb) * 1024 * 1024;
export function kindAllowed(kind: FileKind, s: UploadSettings): boolean {
  return kind === "PDF" ? s.allowPdf : kind === "DOCUMENT" ? s.allowDocuments : kind === "AUDIO" ? s.allowAudio : s.allowImages;
}
export const materialTypeOf = (kind: FileKind): MaterialType => kind;

// ---------- progress ----------
export const percentOf = (done: number, total: number) => (total <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((done / total) * 100))));

// ---------- study streak and daily goal (one place for the constants; configurable later) ----------
export const STREAK_RULE = { minSeconds: 5 * 60, minLessons: 1 } as const;
/** A day counts when the student studied at least 5 minutes OR completed at least one lesson. */
export const dayCounts = (d: { seconds: number; lessonsCompleted: number }) => d.seconds >= STREAK_RULE.minSeconds || d.lessonsCompleted >= STREAK_RULE.minLessons;
/** Consecutive counted days ending today or yesterday (a day without study yet does not break yesterday's streak). */
export function computeStreak(countedDays: Iterable<string>, today: string): number {
  const set = new Set(countedDays);
  let day = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(day)) { n++; day = addDays(day, -1); if (n > 5000) break; }
  return n;
}
export const goalProgress = (secondsToday: number, goalMinutes: number) => ({ minutes: Math.floor(secondsToday / 60), goal: goalMinutes, percent: percentOf(secondsToday, goalMinutes * 60) });
export { diffDays };

// ---------- heartbeat caps ----------
export const HEARTBEAT = { intervalSec: 30, maxPerBeatSec: 45, minGapSec: 15, maxPerDaySec: 6 * 3600 } as const;
/**
 * How many seconds a heartbeat may add. `claimed` is what the client says (it is only a hint), `sinceLastBeatSec` is measured by the
 * server (null for the first beat). Too-frequent beats add nothing; a long gap adds at most one interval (the user was away).
 */
export function clampHeartbeat(claimed: number, sinceLastBeatSec: number | null, secondsToday: number): number {
  if (!Number.isFinite(claimed) || claimed <= 0) return 0;
  if (sinceLastBeatSec !== null && sinceLastBeatSec < HEARTBEAT.minGapSec) return 0;
  const byGap = sinceLastBeatSec === null ? HEARTBEAT.intervalSec : Math.min(sinceLastBeatSec, HEARTBEAT.maxPerBeatSec);
  const room = Math.max(0, HEARTBEAT.maxPerDaySec - secondsToday);
  return Math.max(0, Math.floor(Math.min(claimed, HEARTBEAT.maxPerBeatSec, byGap, room)));
}
