import "server-only";
import sharp from "sharp";
import { audit } from "./audit";
import { activeGroupIds } from "./content-access";
import { db } from "./db";
import { getNow } from "./now";
import { generateImage, generateVariants, type ImageResult } from "./picture-ai";
import { OCR_MAX_PAGES, formatRange, selectOcrSentences, type OcrSentence } from "./picture-ocr";
import { ocrStory, ocrWordList } from "./picture-ai";
import { parseScanStory, parseScanWordList } from "./picture-scan";
import { parseDocx, selectDocxSentences, type StorySentence, type UnitIssue } from "./picture-docx";
import { MAX_ITEMS, buildImagePrompt, parseBook, selectSentences, shuffleOptions, type Mark, type ParsedBook } from "./picture-core";
import { deletePictureImage, pictureKey, readPictureImage, savePictureImage } from "./picture-store";
import { can } from "./permissions";

/**
 * Picture story, database side. Admin: books, units, sentence check, variants, pictures, publishing.
 * Student: only what is PUBLISHED to one of their ACTIVE groups; the answer is revealed only after answering.
 * The book text (BookSection.wordList / storyText) is never returned by any student function.
 */
type U = { id: string; role: string };
export type Code = "forbidden" | "notFound" | "invalid" | "wrongState" | "tooLarge" | "notDocx" | "noUnits" | "tooMany" | "noSentences" | "notReady" | "noGroups" | "inUse" | "noKey" | "quota" | "failed" | "already" | "finished" | "ocrEmpty" | "badRange" | "tooManyPages"
  | "geminiKey" | "geminiModel" | "geminiTooLarge" | "geminiBadRequest" | "geminiServer" | "geminiNetwork";
export type Err = { ok: false; code: Code; message?: string };
const fail = (code: Code, message?: string): Err => ({ ok: false, code, message });
type Fetch = typeof fetch;
export interface Deps { fetch?: Fetch }
/** The reason the admin sees: what Gemini said, not "something went wrong". */
function aiCode(r: { code: string; kind?: string }): Code {
  if (r.code === "noKey" || r.code === "quota") return r.code;
  if (r.code === "empty") return "ocrEmpty";
  switch (r.kind) {
    case "badKey": return "geminiKey";
    case "modelNotFound": return "geminiModel";
    case "tooLarge": return "geminiTooLarge";
    case "badRequest": return "geminiBadRequest";
    case "quota": return "quota";
    case "server": case "empty": return "geminiServer";
    case "network": return "geminiNetwork";
    default: return "failed";
  }
}
const isAdmin = (u: U) => can(u as never, "picture:manage");

// ================================================================ books
export async function saveBook(user: U, meta: { title: string; originalName: string; pages: number; sizeBytes: number }, book: ParsedBook) {
  if (!isAdmin(user)) return fail("forbidden");
  if (book.units.length === 0) return fail("invalid", "noUnits");
  const row = await db.pictureBook.create({
    data: {
      title: meta.title.slice(0, 120), originalName: meta.originalName.slice(0, 200), pages: meta.pages, sizeBytes: meta.sizeBytes, createdById: user.id,
      sections: { create: book.units.map((u) => ({ unit: u.unit, wordList: u.wordListText, storyText: u.storyText, warnings: u.warnings.join(","), words: { create: u.words.map((w, i) => ({ word: w.word, phonetic: w.phonetic, pos: w.pos, order: i })) } })) },
    },
    select: { id: true },
  });
  await audit({ actorId: user.id, action: "picture.book.upload", entityType: "PictureBook", entityId: row.id, metadata: { title: meta.title, units: book.units.length, pages: meta.pages } });
  return { ok: true as const, id: row.id };
}
export { parseBook };

export async function listBooks(user: U) {
  if (!isAdmin(user)) return null;
  return db.pictureBook.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, pages: true, createdAt: true, sections: { orderBy: { unit: "asc" }, select: { id: true, unit: true, warnings: true, storyText: true, source: true, _count: { select: { words: true, exercises: true } } } } },
  });
}

export async function deleteBook(user: U, id: string) {
  if (!isAdmin(user)) return fail("forbidden");
  const b = await db.pictureBook.findUnique({ where: { id }, select: { title: true, sections: { select: { exercises: { select: { id: true, status: true, _count: { select: { attempts: true } } } } } } } });
  if (!b) return fail("notFound");
  const ex = b.sections.flatMap((s) => s.exercises);
  if (ex.some((e) => e.status === "PUBLISHED" || e._count.attempts > 0)) return fail("inUse");
  for (const e of ex) await removeExerciseFiles(e.id);
  await db.pictureBook.delete({ where: { id } });
  await audit({ actorId: user.id, action: "picture.book.delete", entityType: "PictureBook", entityId: id, metadata: { title: b.title } });
  return { ok: true as const };
}

// ================================================================ books: scanned PDF (OCR by Gemini vision)
export interface OcrInput { number: number; title?: string; unit: number; part: "words" | "story"; from: number; to: number; images: Buffer[] }
/**
 * Reads ONE part of a unit from page pictures: the WORD LIST pages or the story pages (always a separate Gemini call, never mixed).
 * The pictures come from the admin's browser, live in memory for this call and are not stored; only the read text is saved.
 * Reading a part again replaces what that part held before (this is also what "try again" does).
 */
export async function readOcrPart(user: U, input: OcrInput, deps: Deps = {}) {
  if (!isAdmin(user)) return fail("forbidden");
  const count = input.to - input.from + 1;
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 99 || !Number.isInteger(input.unit) || input.unit < 1 || input.unit > 99) return fail("invalid");
  if (input.from < 1 || input.to < input.from) return fail("badRange");
  if (count > OCR_MAX_PAGES) return fail("tooManyPages");
  if (input.images.length !== count) return fail("invalid", "pictures do not match the page range");
  const title = (input.title ?? "").trim().slice(0, 120) || `Book ${input.number}`;
  const range = formatRange({ from: input.from, to: input.to, count });
  const base = { user: user.id, number: input.number, unit: input.unit, pages: count };

  if (input.part === "words") {
    const r = await ocrWordList(input.images, deps.fetch, input.from);
    if (!r.ok) return ocrFail(user, "words", base, r);
    const section = await upsertOcrSection(user, input, title);
    const list = r.value.map((w, i) => `${i + 1}. ${w.word}${w.phonetic ? ` ${w.phonetic}` : ""}${w.pos ? ` ${w.pos}` : ""}`).join("\n");
    await db.$transaction([
      db.bookWord.deleteMany({ where: { sectionId: section.id } }),
      db.bookWord.createMany({ data: r.value.map((w, i) => ({ sectionId: section.id, word: w.word, phonetic: w.phonetic, pos: w.pos, order: i })) }),
      db.bookSection.update({ where: { id: section.id }, data: { wordList: list, wordPages: range, warnings: warningsOf(true, section.storyText) } }),
    ]);
    await audit({ actorId: user.id, action: "picture.ocr.words", entityType: "BookSection", entityId: section.id, metadata: { ...base, words: r.value.length, pageWarnings: r.warnings.length } });
    return { ok: true as const, bookId: section.bookId, sectionId: section.id, count: r.value.length, warnings: r.warnings };
  }
  const r = await ocrStory(input.images, deps.fetch, input.from);
  if (!r.ok) return ocrFail(user, "story", base, r);
  const section = await upsertOcrSection(user, input, title);
  const text = r.value.map((x) => x.text).join(" ");
  await db.bookSection.update({ where: { id: section.id }, data: { storyText: text, storyMarks: JSON.stringify(r.value), storyPages: range, warnings: warningsOf(section.wordList.trim().length > 0, text) } });
  await audit({ actorId: user.id, action: "picture.ocr.story", entityType: "BookSection", entityId: section.id, metadata: { ...base, sentences: r.value.length, pageWarnings: r.warnings.length } });
  return { ok: true as const, bookId: section.bookId, sectionId: section.id, count: r.value.length, warnings: r.warnings };
}
const warningsOf = (hasWords: boolean, story: string) => [hasWords ? "" : "noWordList", story.trim() ? "" : "noStory"].filter(Boolean).join(",");

async function ocrFail(user: U, part: string, base: object, r: { code: string; kind?: string; message: string }) {
  await audit({ actorId: user.id, action: "picture.ocr.fail", entityType: "PictureBook", entityId: "-", metadata: { ...base, part, code: r.code, kind: r.kind } });
  return fail(aiCode(r), r.message);
}

/** The book (found by its number, or made) and the unit of it. A scanned book has no PDF to keep: only its text. */
async function upsertScanSection(user: U, input: { number: number; unit: number; title?: string }, title: string, source: "OCR" | "TESSERACT") {
  let book = await db.pictureBook.findFirst({ where: { number: input.number }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (!book) book = await db.pictureBook.create({ data: { title, originalName: "scan (OCR)", pages: 0, sizeBytes: 0, number: input.number, createdById: user.id }, select: { id: true } });
  else if (input.title?.trim()) await db.pictureBook.update({ where: { id: book.id }, data: { title } });
  const old = await db.bookSection.findUnique({ where: { bookId_unit: { bookId: book.id, unit: input.unit } }, select: { id: true, source: true } });
  if (old && old.source !== source) { // this unit was read another way before: start it again so the sources are never mixed
    await db.$transaction([db.bookWord.deleteMany({ where: { sectionId: old.id } }), db.bookSection.update({ where: { id: old.id }, data: { wordList: "", storyText: "", storyMarks: "", wordPages: "", storyPages: "", rawWords: "", rawStory: "", storyTitle: "", source, warnings: "noWordList,noStory" } })]);
  }
  return db.bookSection.upsert({
    where: { bookId_unit: { bookId: book.id, unit: input.unit } },
    create: { bookId: book.id, unit: input.unit, wordList: "", storyText: "", source, warnings: "noWordList,noStory" },
    update: {},
    select: { id: true, bookId: true, wordList: true, storyText: true },
  });
}
const upsertOcrSection = (user: U, input: OcrInput, title: string) => upsertScanSection(user, input, title, "OCR");

// ================================================================ books: scanned pages read by Tesseract in the browser (only text comes here)
export const MAX_SCAN_TEXT = 120_000;
export interface ScanInput { number: number; title?: string; unit: number; part: "words" | "story"; from: number; to: number; text: string }

/** Cuts the raw text by rules and saves both the raw text (the admin can look at it and correct it) and the result. */
async function applyScanText(sectionId: string, part: "words" | "story", text: string, range?: string) {
  const sec = await db.bookSection.findUniqueOrThrow({ where: { id: sectionId }, select: { storyText: true, _count: { select: { words: true } } } });
  if (part === "words") {
    const p = parseScanWordList(text);
    await db.$transaction([
      db.bookWord.deleteMany({ where: { sectionId } }),
      db.bookWord.createMany({ data: p.words.map((w, i) => ({ sectionId, word: w.word, phonetic: w.phonetic, pos: w.pos, order: i })) }),
      db.bookSection.update({ where: { id: sectionId }, data: { rawWords: text, wordList: text, ...(range && { wordPages: range }), warnings: warningsOf(p.words.length > 0, sec.storyText) } }),
    ]);
    return { count: p.words.length, low: p.words.length < 5, title: "" };
  }
  const p = parseScanStory(text);
  await db.bookSection.update({ where: { id: sectionId }, data: { rawStory: text, storyTitle: p.title, storyText: p.body, storyMarks: "", ...(range && { storyPages: range }), warnings: warningsOf(sec._count.words > 0, p.body) } });
  return { count: p.sentences.length, low: p.sentences.length === 0, title: p.title };
}

/** One part of a unit from text the browser read with Tesseract: the WORD LIST pages or the story pages. */
export async function readScanPart(user: U, input: ScanInput) {
  if (!isAdmin(user)) return fail("forbidden");
  const count = input.to - input.from + 1;
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 99 || !Number.isInteger(input.unit) || input.unit < 1 || input.unit > 99) return fail("invalid");
  if (input.from < 1 || input.to < input.from) return fail("badRange");
  if (count > OCR_MAX_PAGES) return fail("tooManyPages");
  if (input.text.length > MAX_SCAN_TEXT) return fail("tooLarge");
  if (!input.text.trim()) return fail("ocrEmpty", "the pages gave no text");
  const title = (input.title ?? "").trim().slice(0, 120) || `Book ${input.number}`;
  const section = await upsertScanSection(user, input, title, "TESSERACT");
  const r = await applyScanText(section.id, input.part, input.text, formatRange({ from: input.from, to: input.to, count }));
  await audit({ actorId: user.id, action: `picture.scan.${input.part}`, entityType: "BookSection", entityId: section.id, metadata: { number: input.number, unit: input.unit, pages: count, chars: input.text.length, count: r.count } });
  return { ok: true as const, bookId: section.bookId, sectionId: section.id, count: r.count, low: r.low, title: r.title };
}

/** The admin corrected the raw text of a unit: cut it again. (Exercises that were already made keep their sentences.) */
export async function reparseScan(user: U, sectionId: string, part: "words" | "story", text: string) {
  if (!isAdmin(user)) return fail("forbidden");
  if (text.length > MAX_SCAN_TEXT) return fail("tooLarge");
  const sec = await db.bookSection.findUnique({ where: { id: sectionId }, select: { source: true } });
  if (!sec) return fail("notFound");
  if (sec.source !== "TESSERACT") return fail("wrongState");
  const r = await applyScanText(sectionId, part, text);
  await audit({ actorId: user.id, action: `picture.scan.${part}.edit`, entityType: "BookSection", entityId: sectionId, metadata: { chars: text.length, count: r.count } });
  return { ok: true as const, ...r, ...(await scanPreview(sectionId)) };
}

async function scanPreview(sectionId: string) {
  const s = await db.bookSection.findUniqueOrThrow({ where: { id: sectionId }, select: { storyText: true, storyTitle: true, words: { orderBy: { order: "asc" }, select: { word: true, phonetic: true, pos: true } } } });
  return { words: s.words, sentences: s.storyText.trim() ? parseScanStory(s.storyText).sentences.length : 0, storyTitle: s.storyTitle };
}

/** The raw text as read, for the admin only ("view text"). */
export async function getScanText(user: U, sectionId: string) {
  if (!isAdmin(user)) return null;
  const s = await db.bookSection.findUnique({ where: { id: sectionId }, select: { id: true, unit: true, source: true, rawWords: true, rawStory: true, book: { select: { title: true } } } });
  if (!s || s.source !== "TESSERACT") return null;
  return { id: s.id, unit: s.unit, book: s.book.title, rawWords: s.rawWords, rawStory: s.rawStory, ...(await scanPreview(sectionId)) };
}

// ================================================================ books: one DOCX file with all the units (the file itself is never kept)
export interface DocxUnitReport { unit: number; words: number; sentences: number; boldWords: number; hasStory: boolean; title: string; replaced: boolean; saved: boolean; issues: { code: UnitIssue; n?: number }[] }
export interface DocxReport { bookId: string; number: number; units: DocxUnitReport[]; missingUnits: number[]; ignoredBlocks: number; totalWords: number; totalSentences: number; problems: number }

/** The admin uploads the book as .docx: every unit becomes a BookSection (WORD LIST rows + story with its bold words). Only the text is saved. */
export async function importDocx(user: U, input: { number: number; title?: string; fileName?: string; buffer: Buffer }) {
  if (!isAdmin(user)) return fail("forbidden");
  if (!Number.isInteger(input.number) || input.number < 1 || input.number > 99) return fail("invalid");
  const parsed = await parseDocx(input.buffer);
  if (!parsed.ok) {
    await audit({ actorId: user.id, action: "picture.docx.reject", entityType: "PictureBook", entityId: "-", metadata: { code: parsed.code, number: input.number } });
    return fail(parsed.code === "tooLarge" ? "tooLarge" : parsed.code === "noUnits" ? "noUnits" : "notDocx", parsed.seen?.join("\n"));
  }
  const d = parsed.value;
  const title = (input.title ?? "").trim().slice(0, 120) || (input.fileName ?? "").replace(/\.docx$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 120) || `Book ${input.number}`;
  const save = d.units.filter((u) => !u.issues.some((i) => i.code === "duplicate")); // a unit number that comes twice: the first one is kept
  const out = await db.$transaction(async (tx) => {
    let book = await tx.pictureBook.findFirst({ where: { number: input.number }, orderBy: { createdAt: "asc" }, select: { id: true } });
    if (!book) book = await tx.pictureBook.create({ data: { title, originalName: "DOCX import", pages: 0, sizeBytes: 0, number: input.number, createdById: user.id }, select: { id: true } });
    else if (input.title?.trim()) await tx.pictureBook.update({ where: { id: book.id }, data: { title } });
    const reports: DocxUnitReport[] = [];
    for (const u of d.units) {
      const base = { unit: u.unit, words: u.words.length, sentences: u.sentences.length, boldWords: u.sentences.reduce((n, x) => n + x.bold.length, 0), hasStory: u.sentences.length > 0, title: u.title, issues: u.issues };
      if (!save.includes(u)) { reports.push({ ...base, replaced: false, saved: false }); continue; }
      const old = await tx.bookSection.findUnique({ where: { bookId_unit: { bookId: book.id, unit: u.unit } }, select: { id: true } });
      const storyText = u.paragraphs.join("\n\n");
      const data = {
        wordList: u.words.map((w) => `${w.word} ${w.phonetic} ${w.pos}`.trim()).join("\n"), storyText, storyMarks: JSON.stringify(u.sentences), storyTitle: u.title,
        source: "DOCX", wordPages: "", storyPages: "", rawWords: "", rawStory: "", warnings: warningsOf(u.words.length > 0, storyText),
      };
      const sec = old ? await tx.bookSection.update({ where: { id: old.id }, data, select: { id: true } }) : await tx.bookSection.create({ data: { bookId: book.id, unit: u.unit, ...data }, select: { id: true } });
      await tx.bookWord.deleteMany({ where: { sectionId: sec.id } });
      if (u.words.length) await tx.bookWord.createMany({ data: u.words.map((w, i) => ({ sectionId: sec.id, word: w.word, phonetic: w.phonetic, pos: w.pos, order: i })) });
      reports.push({ ...base, replaced: !!old, saved: true });
    }
    return { bookId: book.id, reports };
  }, { timeout: 120_000, maxWait: 20_000 });
  const units = out.reports;
  const problems = units.filter((u) => u.issues.some((i) => !["rowsSkipped", "noPos", "noTitle"].includes(i.code))).length + d.missingUnits.length;
  const report: DocxReport = { bookId: out.bookId, number: input.number, units, missingUnits: d.missingUnits, ignoredBlocks: d.ignoredBlocks, totalWords: units.filter((u) => u.saved).reduce((n, u) => n + u.words, 0), totalSentences: units.filter((u) => u.saved).reduce((n, u) => n + u.sentences, 0), problems };
  await audit({ actorId: user.id, action: "picture.docx.import", entityType: "PictureBook", entityId: out.bookId, metadata: { number: input.number, units: units.filter((u) => u.saved).length, words: report.totalWords, sentences: report.totalSentences, problems, missing: d.missingUnits.length } });
  return { ok: true as const, report };
}

// ================================================================ 2. choosing sentences
export interface Report {
  words: number; sentences: number; picked: number; missing: string[]; foundWords: number;
  /** scanned book only: the two sources compared (WORD LIST and the red/bold words of the story) */
  source?: "OCR" | "DOCX"; markedNotInList?: string[]; listNotMarked?: string[]; /** DOCX only: the story has no bold word at all, so the WORD LIST alone was used */ boldMissing?: boolean;
  /** which Gemini model wrote the variants, and whether the fallback model had to answer (503 / 429 on the main one) */
  variants?: { model: string; fallback: boolean };
}

export async function createExercise(user: U, sectionId: string) {
  if (!isAdmin(user)) return fail("forbidden");
  const s = await db.bookSection.findUnique({ where: { id: sectionId }, select: { unit: true, storyText: true, source: true, storyMarks: true, book: { select: { title: true } }, words: { orderBy: { order: "asc" }, select: { word: true } } } });
  if (!s) return fail("notFound");
  if (!s.storyText.trim() || s.words.length === 0) return fail("invalid", "emptyUnit");
  let sel, report: Report;
  if (s.source === "OCR") {
    sel = selectOcrSentences(JSON.parse(s.storyMarks || "[]") as OcrSentence[], s.words);
    report = { words: sel.wordCount, sentences: sel.totalSentences, picked: sel.sentences.length, missing: sel.missingWords, foundWords: sel.foundWords.length, source: "OCR", markedNotInList: sel.markedNotInList, listNotMarked: sel.listNotMarked };
  } else if (s.source === "DOCX") {
    // two sources: the WORD LIST table and the words written in bold in the story; the difference goes to the report
    const d = selectDocxSentences(JSON.parse(s.storyMarks || "[]") as StorySentence[], s.words);
    sel = d;
    report = { words: d.wordCount, sentences: d.totalSentences, picked: d.sentences.length, missing: d.missingWords, foundWords: d.foundWords.length, source: "DOCX", markedNotInList: d.markedNotInList, listNotMarked: d.listNotMarked, boldMissing: d.boldMissing };
  } else {
    sel = selectSentences(s.storyText, s.words);
    report = { words: sel.wordCount, sentences: sel.totalSentences, picked: sel.sentences.length, missing: sel.missingWords, foundWords: sel.foundWords.length };
  }
  if (sel.sentences.length === 0) return fail("noSentences");
  const ex = await db.pictureExercise.create({
    data: {
      sectionId, title: `${s.book.title} · Unit ${s.unit}`.slice(0, 160), createdById: user.id, report: JSON.stringify(report),
      items: { create: sel.sentences.map((x, i) => ({ order: i, sentence: x.text, marks: JSON.stringify(x.marks) })) },
    },
    select: { id: true },
  });
  await audit({ actorId: user.id, action: "picture.exercise.create", entityType: "PictureExercise", entityId: ex.id, metadata: { sectionId, source: report.source ?? "TEXT", words: report.words, sentences: report.sentences, picked: report.picked, missing: report.missing.length, markedNotInList: report.markedNotInList?.length, listNotMarked: report.listNotMarked?.length, boldMissing: report.boldMissing } });
  return { ok: true as const, id: ex.id };
}

export async function setItemSelected(user: U, itemId: string, selected: boolean) {
  if (!isAdmin(user)) return fail("forbidden");
  const it = await db.pictureItem.findUnique({ where: { id: itemId }, select: { exercise: { select: { status: true } } } });
  if (!it) return fail("notFound");
  if (it.exercise.status !== "SELECTING") return fail("wrongState");
  await db.pictureItem.update({ where: { id: itemId }, data: { selected } });
  return { ok: true as const };
}

/** The admin approves the list: unticked sentences are dropped and only then the next step (variants) is possible. */
export async function confirmSentences(user: U, exerciseId: string) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true, items: { orderBy: { order: "asc" }, select: { id: true, selected: true } } } });
  if (!e) return fail("notFound");
  if (e.status !== "SELECTING") return fail("wrongState");
  const keep = e.items.filter((i) => i.selected);
  if (keep.length === 0) return fail("noSentences");
  if (keep.length > MAX_ITEMS) return fail("tooMany", String(MAX_ITEMS));
  await db.$transaction([
    db.pictureItem.deleteMany({ where: { exerciseId, selected: false } }),
    ...keep.map((k, i) => db.pictureItem.update({ where: { id: k.id }, data: { order: i } })),
    db.pictureExercise.update({ where: { id: exerciseId }, data: { status: "CONFIRMED", error: "" } }),
  ]);
  await audit({ actorId: user.id, action: "picture.exercise.confirm", entityType: "PictureExercise", entityId: exerciseId, metadata: { sentences: keep.length } });
  return { ok: true as const, count: keep.length };
}

// ================================================================ 3. variants (Gemini)
async function removeExerciseFiles(exerciseId: string) {
  const opts = await db.pictureOption.findMany({ where: { item: { exerciseId }, imageKey: { not: null } }, select: { imageKey: true } });
  for (const o of opts) if (o.imageKey) await deletePictureImage(o.imageKey);
  const scenes = await db.pictureItem.findMany({ where: { exerciseId, sceneKey: { not: null } }, select: { sceneKey: true } });
  for (const i of scenes) if (i.sceneKey) await deletePictureImage(i.sceneKey);
}

export async function makeVariants(user: U, exerciseId: string, deps: Deps = {}) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true, report: true, section: { select: { storyText: true } }, items: { orderBy: { order: "asc" }, select: { id: true, sentence: true, marks: true } } } });
  if (!e) return fail("notFound");
  if (e.status !== "CONFIRMED" && e.status !== "DRAFT") return fail("wrongState");
  const asked = e.items.map((it, index) => ({ index, sentence: it.sentence, words: [...new Set((JSON.parse(it.marks) as Mark[]).map((m) => m.word))] }));
  const r = await generateVariants(e.section.storyText, asked, deps.fetch);
  if (!r.ok) {
    await db.pictureExercise.update({ where: { id: exerciseId }, data: { error: r.message.slice(0, 500) } });
    await audit({ actorId: user.id, action: "picture.variants.fail", entityType: "PictureExercise", entityId: exerciseId, metadata: { code: r.code } });
    return fail(aiCode(r), r.message);
  }
  await removeExerciseFiles(exerciseId); // a repeated run replaces the earlier variants and pictures
  await db.$transaction([
    db.pictureOption.deleteMany({ where: { item: { exerciseId } } }),
    ...e.items.flatMap((it, index) => {
      const v = r.items.get(index)!;
      return [
        db.pictureItem.update({ where: { id: it.id }, data: { question: v.question, scenePrompt: v.scenePrompt, sceneKey: null, sceneStatus: "PENDING", sceneError: "", sceneVersion: 0 } }),
        db.pictureOption.createMany({ data: v.options.map((o, k) => ({ itemId: it.id, order: k, kind: o.kind, isCorrect: o.kind === "CORRECT", text: o.text, imagePrompt: o.imagePrompt, note: o.note })) }),
      ];
    }),
    db.pictureExercise.update({ where: { id: exerciseId }, data: { status: "DRAFT", character: r.character, error: "", report: JSON.stringify({ ...(JSON.parse(e.report || "{}") as Report), variants: { model: r.model, fallback: r.fallback } }) } }),
  ]);
  await audit({ actorId: user.id, action: "picture.variants.make", entityType: "PictureExercise", entityId: exerciseId, metadata: { items: e.items.length, model: r.model, fallback: r.fallback } });
  return { ok: true as const };
}

// ================================================================ 4. pictures (Cloudflare)
export interface Progress { total: number; done: number; failed: number; pending: number; failedIds: string[] }
export async function imageProgress(user: U, exerciseId: string): Promise<Progress | null> {
  if (!isAdmin(user)) return null;
  // every sentence has 5 pictures: its own scene and the 4 variants
  const [opts, items] = await Promise.all([
    db.pictureOption.findMany({ where: { item: { exerciseId } }, select: { id: true, imageStatus: true } }),
    db.pictureItem.findMany({ where: { exerciseId }, select: { id: true, sceneStatus: true } }),
  ]);
  const all = [...opts.map((o) => ({ id: o.id, s: o.imageStatus })), ...items.map((i) => ({ id: i.id, s: i.sceneStatus }))];
  const count = (st: string) => all.filter((x) => x.s === st).length;
  return { total: all.length, done: count("DONE"), failed: count("FAILED"), pending: all.length - count("DONE") - count("FAILED"), failedIds: all.filter((x) => x.s === "FAILED").map((x) => x.id) };
}

/** A real picture only: sharp refuses anything else. Stored small (webp, at most 768 px) to keep the disk and the phones light. */
async function storePicture(exerciseId: string, optionId: string, version: number, raw: Buffer) {
  const webp = await sharp(raw, { limitInputPixels: 40_000_000 }).rotate().resize(768, 768, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
  const key = pictureKey(exerciseId, optionId, version);
  await savePictureImage(key, webp);
  return key;
}

/** One picture to draw: a variant of a sentence ("option") or the big scene of the sentence ("scene"). */
interface Slot { kind: "option" | "scene"; id: string; prompt: string; key: string | null; version: number }
async function setSlot(slot: Pick<Slot, "kind" | "id">, d: { status?: string; error?: string; key?: string; version?: number }) {
  if (slot.kind === "option") await db.pictureOption.update({ where: { id: slot.id }, data: { ...(d.status && { imageStatus: d.status }), ...(d.error !== undefined && { imageError: d.error }), ...(d.key && { imageKey: d.key }), ...(d.version !== undefined && { imageVersion: d.version }) } });
  else await db.pictureItem.update({ where: { id: slot.id }, data: { ...(d.status && { sceneStatus: d.status }), ...(d.error !== undefined && { sceneError: d.error }), ...(d.key && { sceneKey: d.key }), ...(d.version !== undefined && { sceneVersion: d.version }) } });
}

async function drawOne(exerciseId: string, character: string, o: Slot, deps: Deps): Promise<{ status: "DONE" | "FAILED" | "QUOTA" | "NOKEY"; message?: string }> {
  const r: ImageResult = await generateImage(buildImagePrompt(character, o.prompt), deps.fetch);
  if (!r.ok) {
    if (r.code === "quota") { await setSlot(o, { status: "PENDING" }); return { status: "QUOTA", message: r.message }; }
    if (r.code === "noKey") { await setSlot(o, { status: "PENDING" }); return { status: "NOKEY", message: r.message }; }
    await setSlot(o, { status: "FAILED", error: r.message.slice(0, 200) });
    return { status: "FAILED", message: r.message };
  }
  try {
    const version = o.version + 1;
    const key = await storePicture(exerciseId, o.id, version, r.image);
    if (o.key) await deletePictureImage(o.key);
    await setSlot(o, { key, version, status: "DONE", error: "" });
    return { status: "DONE" };
  } catch {
    await setSlot(o, { status: "FAILED", error: "not a valid picture" });
    return { status: "FAILED", message: "not a valid picture" };
  }
}

/** The next pictures still to draw, sentence by sentence: the scene first, then its four variants. */
async function pendingSlots(exerciseId: string, take: number): Promise<Slot[]> {
  const items = await db.pictureItem.findMany({
    where: { exerciseId, OR: [{ sceneStatus: "PENDING" }, { options: { some: { imageStatus: "PENDING" } } }] },
    orderBy: { order: "asc" }, take: take + 1,
    select: { id: true, scenePrompt: true, sceneKey: true, sceneVersion: true, sceneStatus: true, options: { where: { imageStatus: "PENDING" }, orderBy: { order: "asc" }, select: { id: true, imagePrompt: true, imageKey: true, imageVersion: true } } },
  });
  const out: Slot[] = [];
  for (const i of items) {
    if (i.sceneStatus === "PENDING") out.push({ kind: "scene", id: i.id, prompt: i.scenePrompt, key: i.sceneKey, version: i.sceneVersion });
    for (const o of i.options) out.push({ kind: "option", id: o.id, prompt: o.imagePrompt, key: o.imageKey, version: o.imageVersion });
    if (out.length >= take) break;
  }
  return out.slice(0, take);
}
async function claim(o: Slot): Promise<boolean> {
  const n = o.kind === "option"
    ? await db.pictureOption.updateMany({ where: { id: o.id, imageStatus: "PENDING" }, data: { imageStatus: "RUNNING" } })
    : await db.pictureItem.updateMany({ where: { id: o.id, sceneStatus: "PENDING" }, data: { sceneStatus: "RUNNING" } });
  return n.count === 1;
}

export type StepStop = "done" | "quota" | "noKey" | "budget";
/**
 * One slice of picture making (a few at a time, within `budgetMs`). The page calls it again and again and shows "3/12";
 * calling it after a stop (quota, closed browser) simply continues with the pictures that are still missing.
 * `retry` also takes the ones that failed or were left half-done.
 */
export async function generateImagesStep(user: U, exerciseId: string, opts: { retry?: boolean; budgetMs?: number; concurrency?: number } = {}, deps: Deps = {}) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true, character: true } });
  if (!e) return fail("notFound");
  if (e.status !== "DRAFT") return fail("wrongState");
  if (opts.retry) await db.$transaction([
    db.pictureOption.updateMany({ where: { item: { exerciseId }, imageStatus: { in: ["FAILED", "RUNNING"] } }, data: { imageStatus: "PENDING", imageError: "" } }),
    db.pictureItem.updateMany({ where: { exerciseId, sceneStatus: { in: ["FAILED", "RUNNING"] } }, data: { sceneStatus: "PENDING", sceneError: "" } }),
  ]);
  const started = Date.now(), budget = opts.budgetMs ?? 40_000, conc = Math.max(1, opts.concurrency ?? 3);
  let stop: StepStop = "done";
  for (;;) {
    if (Date.now() - started > budget) { stop = "budget"; break; }
    const batch = await pendingSlots(exerciseId, conc);
    if (batch.length === 0) break;
    const claimed: Slot[] = [];
    for (const o of batch) if (await claim(o)) claimed.push(o);
    if (claimed.length === 0) { stop = "budget"; break; } // somebody else is drawing them
    const res = await Promise.all(claimed.map((o) => drawOne(exerciseId, e.character, o, deps)));
    const hard = res.find((x) => x.status === "QUOTA" || x.status === "NOKEY");
    if (hard) { stop = hard.status === "QUOTA" ? "quota" : "noKey"; for (const o of claimed.filter((_, i) => res[i]!.status !== "DONE" && res[i]!.status !== "FAILED")) await setSlot(o, { status: "PENDING" }); break; }
  }
  const progress = (await imageProgress(user, exerciseId))!;
  await audit({ actorId: user.id, action: "picture.images.step", entityType: "PictureExercise", entityId: exerciseId, metadata: { stop, done: progress.done, failed: progress.failed, total: progress.total } });
  return { ok: true as const, stop, progress };
}

export async function regenerateOption(user: U, optionId: string, deps: Deps = {}) {
  if (!isAdmin(user)) return fail("forbidden");
  const o = await db.pictureOption.findUnique({ where: { id: optionId }, select: { id: true, imagePrompt: true, imageKey: true, imageVersion: true, item: { select: { exerciseId: true, exercise: { select: { status: true, character: true } } } } } });
  if (!o) return fail("notFound");
  if (o.item.exercise.status !== "DRAFT") return fail("wrongState");
  const r = await drawOne(o.item.exerciseId, o.item.exercise.character, { kind: "option", id: o.id, prompt: o.imagePrompt, key: o.imageKey, version: o.imageVersion }, deps);
  if (r.status === "QUOTA") return fail("quota", r.message);
  if (r.status === "NOKEY") return fail("noKey", r.message);
  if (r.status === "FAILED") return fail("failed", r.message);
  await audit({ actorId: user.id, action: "picture.image.regenerate", entityType: "PictureOption", entityId: optionId, metadata: { exerciseId: o.item.exerciseId } });
  return { ok: true as const };
}

/** Draws the big picture of one sentence again. */
export async function regenerateScene(user: U, itemId: string, deps: Deps = {}) {
  if (!isAdmin(user)) return fail("forbidden");
  const i = await db.pictureItem.findUnique({ where: { id: itemId }, select: { id: true, exerciseId: true, scenePrompt: true, sceneKey: true, sceneVersion: true, exercise: { select: { status: true, character: true } } } });
  if (!i) return fail("notFound");
  if (i.exercise.status !== "DRAFT") return fail("wrongState");
  const r = await drawOne(i.exerciseId, i.exercise.character, { kind: "scene", id: i.id, prompt: i.scenePrompt, key: i.sceneKey, version: i.sceneVersion }, deps);
  if (r.status === "QUOTA") return fail("quota", r.message);
  if (r.status === "NOKEY") return fail("noKey", r.message);
  if (r.status === "FAILED") return fail("failed", r.message);
  await audit({ actorId: user.id, action: "picture.scene.regenerate", entityType: "PictureItem", entityId: itemId, metadata: { exerciseId: i.exerciseId } });
  return { ok: true as const };
}

/** Text of a variant (and the prompt its picture is drawn from) can be corrected while the exercise is a draft. */
export async function editOption(user: U, optionId: string, patch: { text?: string; imagePrompt?: string; note?: string }) {
  if (!isAdmin(user)) return fail("forbidden");
  const o = await db.pictureOption.findUnique({ where: { id: optionId }, select: { item: { select: { exercise: { select: { status: true } } } } } });
  if (!o) return fail("notFound");
  if (o.item.exercise.status !== "DRAFT") return fail("wrongState");
  const data: Record<string, string> = {};
  if (patch.text !== undefined) { const t = patch.text.trim(); if (t.length < 2 || t.length > 240) return fail("invalid"); data.text = t; }
  if (patch.imagePrompt !== undefined) { const t = patch.imagePrompt.trim(); if (t.length < 2 || t.length > 500) return fail("invalid"); data.imagePrompt = t; }
  if (patch.note !== undefined) { const t = patch.note.trim(); if (t.length > 200) return fail("invalid"); data.note = t; }
  await db.pictureOption.update({ where: { id: optionId }, data });
  await audit({ actorId: user.id, action: "picture.option.edit", entityType: "PictureOption", entityId: optionId, metadata: { fields: Object.keys(data) } });
  return { ok: true as const };
}

// ================================================================ 5. publishing
export async function publishExercise(user: U, exerciseId: string, groupIds: string[]) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true, items: { select: { sceneStatus: true, options: { select: { imageStatus: true } } } } } });
  if (!e) return fail("notFound");
  if (e.status !== "DRAFT") return fail("wrongState");
  if (e.items.length === 0 || e.items.some((i) => i.sceneStatus !== "DONE" || i.options.length !== 4 || i.options.some((o) => o.imageStatus !== "DONE"))) return fail("notReady");
  const ids = [...new Set(groupIds)];
  if (ids.length === 0) return fail("noGroups");
  const groups = await db.group.findMany({ where: { id: { in: ids }, status: { not: "ARCHIVED" } }, select: { id: true } });
  if (groups.length !== ids.length) return fail("invalid");
  await db.$transaction([
    db.pictureExerciseGroup.deleteMany({ where: { exerciseId } }),
    db.pictureExerciseGroup.createMany({ data: ids.map((groupId) => ({ exerciseId, groupId })) }),
    db.pictureExercise.update({ where: { id: exerciseId }, data: { status: "PUBLISHED", publishedAt: getNow() } }),
  ]);
  await audit({ actorId: user.id, action: "picture.exercise.publish", entityType: "PictureExercise", entityId: exerciseId, metadata: { groups: ids } });
  return { ok: true as const };
}

export async function unpublishExercise(user: U, exerciseId: string) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true } });
  if (!e) return fail("notFound");
  if (e.status !== "PUBLISHED") return fail("wrongState");
  await db.pictureExercise.update({ where: { id: exerciseId }, data: { status: "DRAFT" } });
  await audit({ actorId: user.id, action: "picture.exercise.unpublish", entityType: "PictureExercise", entityId: exerciseId });
  return { ok: true as const };
}

export async function deleteExercise(user: U, exerciseId: string) {
  if (!isAdmin(user)) return fail("forbidden");
  const e = await db.pictureExercise.findUnique({ where: { id: exerciseId }, select: { status: true, _count: { select: { attempts: true } } } });
  if (!e) return fail("notFound");
  if (e.status === "PUBLISHED" || e._count.attempts > 0) return fail("inUse");
  await removeExerciseFiles(exerciseId);
  await db.pictureExercise.delete({ where: { id: exerciseId } });
  await audit({ actorId: user.id, action: "picture.exercise.delete", entityType: "PictureExercise", entityId: exerciseId });
  return { ok: true as const };
}

export async function listExercises(user: U) {
  if (!isAdmin(user)) return null;
  const rows = await db.pictureExercise.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, title: true, status: true, createdAt: true, _count: { select: { items: true, attempts: true } }, groups: { select: { group: { select: { name: true } } } } },
  });
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, createdAt: r.createdAt, items: r._count.items, attempts: r._count.attempts, groups: r.groups.map((g) => g.group.name) }));
}

export async function getExerciseAdmin(user: U, id: string) {
  if (!isAdmin(user)) return null;
  const e = await db.pictureExercise.findUnique({
    where: { id },
    include: { items: { orderBy: { order: "asc" }, include: { options: { orderBy: { order: "asc" } } } }, groups: { select: { groupId: true } }, section: { select: { unit: true, book: { select: { id: true, title: true } }, words: { orderBy: { order: "asc" }, select: { word: true, phonetic: true, pos: true } } } } },
  });
  if (!e) return null;
  return {
    id: e.id, title: e.title, status: e.status, character: e.character, error: e.error, report: JSON.parse(e.report || "{}") as Report, groupIds: e.groups.map((g) => g.groupId),
    book: e.section.book, unit: e.section.unit, words: e.section.words,
    items: e.items.map((i) => ({ id: i.id, order: i.order, sentence: i.sentence, marks: JSON.parse(i.marks) as Mark[], selected: i.selected, question: i.question, scenePrompt: i.scenePrompt, sceneStatus: i.sceneStatus, sceneError: i.sceneError, sceneVersion: i.sceneVersion, options: i.options.map((o) => ({ id: o.id, order: o.order, kind: o.kind, isCorrect: o.isCorrect, text: o.text, imagePrompt: o.imagePrompt, note: o.note, imageStatus: o.imageStatus, imageError: o.imageError, imageVersion: o.imageVersion })) })),
  };
}

// ================================================================ 6. the student
/** Published to one of the student's ACTIVE groups (a group they left gives nothing). */
async function studentWhere(userId: string) { return { status: "PUBLISHED", groups: { some: { groupId: { in: await activeGroupIds(userId) } } } }; }

async function accessibleExercise(user: U, id: string) {
  if (user.role !== "STUDENT") return null;
  const e = await db.pictureExercise.findFirst({ where: { id, ...(await studentWhere(user.id)) }, select: { id: true } });
  return e && can(user as never, "picture:play", { entitled: true, published: true }) ? e : null;
}

export async function availableExercises(user: U) {
  if (user.role !== "STUDENT" || !can(user as never, "picture:play", { entitled: true, published: true })) return [];
  const rows = await db.pictureExercise.findMany({
    where: await studentWhere(user.id), orderBy: { publishedAt: "desc" },
    select: { id: true, title: true, _count: { select: { items: true } }, attempts: { where: { studentId: user.id }, orderBy: { startedAt: "desc" }, select: { finishedAt: true, score: true, total: true } } },
  });
  return rows.map((r) => ({ id: r.id, title: r.title, items: r._count.items, finished: r.attempts.filter((a) => a.finishedAt).length, best: Math.max(-1, ...r.attempts.filter((a) => a.finishedAt).map((a) => a.score ?? 0)), unfinished: r.attempts.some((a) => !a.finishedAt) }));
}

export type PlayView =
  | { ok: true; attemptId: string; total: number; answered: number; finished: false; current: { itemId: string; number: number; sentence: string; marks: Mark[]; question: string; options: { id: string }[] } }
  | { ok: true; attemptId: string; total: number; answered: number; finished: true; score: number; results: { itemId: string; sentence: string; correct: boolean }[] };

/** Opens (or continues) the student's attempt. Before an answer the page gets NO sign of which picture is right except the sentence picture itself. */
export async function playView(user: U, exerciseId: string, now: Date = getNow(), opts: { newAttempt?: boolean } = {}): Promise<PlayView | Err> {
  if (!(await accessibleExercise(user, exerciseId))) return fail("notFound");
  const items = await db.pictureItem.findMany({ where: { exerciseId }, orderBy: { order: "asc" }, select: { id: true, sentence: true, marks: true, question: true, options: { select: { id: true } } } });
  if (items.length === 0) return fail("notFound");
  let attempt = await db.pictureAttempt.findFirst({ where: { exerciseId, studentId: user.id }, orderBy: { startedAt: "desc" }, include: { answers: true } });
  if (!attempt || (attempt.finishedAt && opts.newAttempt)) attempt = await db.pictureAttempt.create({ data: { exerciseId, studentId: user.id, startedAt: now, total: items.length }, include: { answers: true } });
  const done = new Map(attempt.answers.map((a) => [a.itemId, a]));
  if (attempt.finishedAt) {
    return { ok: true, attemptId: attempt.id, total: items.length, answered: items.length, finished: true, score: attempt.score ?? 0, results: items.map((i) => ({ itemId: i.id, sentence: i.sentence, correct: done.get(i.id)?.correct ?? false })) };
  }
  const next = items.find((i) => !done.has(i.id));
  if (!next) return fail("finished");
  const shuffled = shuffleOptions(next.options.map((o) => o.id).sort(), `${attempt.id}:${next.id}`);
  return { ok: true, attemptId: attempt.id, total: items.length, answered: done.size, finished: false, current: { itemId: next.id, number: done.size + 1, sentence: next.sentence, marks: JSON.parse(next.marks) as Mark[], question: next.question, options: shuffled.map((id) => ({ id })) } };
}

export interface Feedback { correct: boolean; correctOptionId: string; kind: string; note: string; correctText: string; finished: boolean; score?: number }

export async function answerItem(user: U, attemptId: string, itemId: string, optionId: string, now: Date = getNow()): Promise<{ ok: true; feedback: Feedback } | Err> {
  if (user.role !== "STUDENT") return fail("forbidden");
  const a = await db.pictureAttempt.findFirst({ where: { id: attemptId, studentId: user.id }, select: { id: true, exerciseId: true, finishedAt: true, total: true } });
  if (!a) return fail("notFound");
  if (a.finishedAt) return fail("finished");
  if (!(await accessibleExercise(user, a.exerciseId))) return fail("notFound");
  const item = await db.pictureItem.findFirst({ where: { id: itemId, exerciseId: a.exerciseId }, select: { options: { select: { id: true, isCorrect: true, kind: true, note: true, text: true } } } });
  const chosen = item?.options.find((o) => o.id === optionId);
  if (!item || !chosen) return fail("invalid");
  const right = item.options.find((o) => o.isCorrect)!;
  try {
    await db.pictureAnswer.create({ data: { attemptId, itemId, optionId, correct: chosen.isCorrect, answeredAt: now } });
  } catch { return fail("already"); } // a second answer to the same sentence (double click, old tab) is refused by the unique key
  const count = await db.pictureAnswer.count({ where: { attemptId } });
  let score: number | undefined;
  const finished = count >= a.total;
  if (finished) {
    score = await db.pictureAnswer.count({ where: { attemptId, correct: true } });
    await db.pictureAttempt.update({ where: { id: attemptId }, data: { finishedAt: now, score } });
  }
  return { ok: true, feedback: { correct: chosen.isCorrect, correctOptionId: right.id, kind: chosen.isCorrect ? "CORRECT" : chosen.kind, note: chosen.isCorrect ? "" : chosen.note, correctText: right.text, finished, score } };
}

// ================================================================ picture files
export async function readOptionImage(user: U, optionId: string): Promise<Buffer | null> {
  const o = await db.pictureOption.findUnique({ where: { id: optionId }, select: { imageKey: true, imageStatus: true, item: { select: { exerciseId: true } } } });
  if (!o?.imageKey || o.imageStatus !== "DONE") return null;
  if (!isAdmin(user) && !(await accessibleExercise(user, o.item.exerciseId))) return null;
  return readPictureImage(o.imageKey);
}
/** The big picture that goes with a sentence: its own scene picture (never the picture of the right variant). */
export async function readItemImage(user: U, itemId: string): Promise<Buffer | null> {
  const i = await db.pictureItem.findUnique({ where: { id: itemId }, select: { sceneKey: true, sceneStatus: true, exerciseId: true } });
  if (!i?.sceneKey || i.sceneStatus !== "DONE") return null;
  if (!isAdmin(user) && !(await accessibleExercise(user, i.exerciseId))) return null;
  return readPictureImage(i.sceneKey);
}
