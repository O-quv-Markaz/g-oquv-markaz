import { z } from "zod";
import { COURSE_STATUS, CONTENT_LANGUAGES, CONTENT_LEVELS, LESSON_STATUS, MATERIAL_CATEGORIES, MATERIAL_SKILLS, MATERIAL_TYPES, VISIBILITY, blockSchema } from "./learn-core";

const e = (k: string) => ({ error: k });
const text = (max: number, k = "tooLong") => z.string().trim().max(max, e(k));
const idList = z.array(z.string().min(1).max(40)).max(200);
const level = z.enum(CONTENT_LEVELS as unknown as [string, ...string[]], e("levelInvalid")).nullable();

export const materialInput = z.object({
  id: z.string().min(1).max(40).optional(),
  title: z.string().trim().min(2, e("titleRequired")).max(160, e("tooLong")),
  description: text(2000),
  type: z.enum(MATERIAL_TYPES, e("typeInvalid")),
  category: z.enum(MATERIAL_CATEGORIES, e("required")),
  skill: z.enum(MATERIAL_SKILLS, e("required")),
  level,
  language: z.enum(CONTENT_LANGUAGES, e("required")),
  /** an uploaded file (key returned by the upload route) for PDF / DOCUMENT / AUDIO / IMAGE */
  fileKey: z.string().max(120).nullable(),
  originalName: text(160).nullable(),
  sizeBytes: z.number().int().min(0).max(600 * 1024 * 1024).default(0),
  url: text(300).nullable(),
  coverKey: z.string().max(120).nullable(),
  removeCover: z.boolean().default(false),
  allowDownload: z.boolean(),
  status: z.enum(COURSE_STATUS, e("required")),
  visibility: z.enum(VISIBILITY, e("required")),
  groupIds: idList,
});

export const courseInput = z.object({
  id: z.string().min(1).max(40).optional(),
  title: z.string().trim().min(2, e("titleRequired")).max(160, e("tooLong")),
  description: text(2000),
  level,
  language: z.enum(CONTENT_LANGUAGES, e("required")),
  coverKey: z.string().max(120).nullable(),
  removeCover: z.boolean().default(false),
  visibility: z.enum(VISIBILITY, e("required")),
  groupIds: idList,
});

export const vocabRow = z.object({ word: z.string().trim().min(1, e("required")).max(120, e("tooLong")), translationUz: text(160), translationRu: text(160), example: text(300) });
export const lessonInput = z.object({
  id: z.string().min(1).max(40),
  title: z.string().trim().min(2, e("titleRequired")).max(160, e("tooLong")),
  estimatedMinutes: z.number().int().min(1, e("minutesInvalid")).max(600, e("minutesInvalid")),
  blocks: z.array(blockSchema).max(100),
  vocabulary: z.array(vocabRow).max(300),
});
export const lessonStatus = z.enum(LESSON_STATUS);
export const learningSettingsInput = z.object({
  docMb: z.number({ error: "numberInvalid" }).int(e("numberInvalid")).min(1, e("numberInvalid")).max(500, e("numberInvalid")),
  imageMb: z.number({ error: "numberInvalid" }).int(e("numberInvalid")).min(1, e("numberInvalid")).max(25, e("numberInvalid")),
  allowPdf: z.boolean(), allowDocuments: z.boolean(), allowAudio: z.boolean(), allowImages: z.boolean(),
});

/** "word<TAB>uz<TAB>ru<TAB>example" or comma / semicolon separated lines, pasted from a spreadsheet or a document. */
export function parseVocabPaste(textBlock: string) {
  return textBlock.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 300).map((line) => {
    const cols = (line.includes("\t") ? line.split("\t") : line.includes(";") ? line.split(";") : line.split(/\s[-–—]\s|,/)).map((c) => c.trim());
    return { word: cols[0] ?? "", translationUz: cols[1] ?? "", translationRu: cols[2] ?? "", example: cols[3] ?? "" };
  }).filter((r) => r.word);
}
