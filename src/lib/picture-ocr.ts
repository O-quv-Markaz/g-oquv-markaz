import { z } from "zod";
import { findWords, matcherFor, type Selection, type WordEntry } from "./picture-core";

/**
 * Picture story, scanned books (pure code, no I/O). The browser turns the chosen pages into pictures, Gemini vision reads them,
 * and this file checks what comes back. Two parts are read separately, never mixed: the WORD LIST pages and the story pages.
 */
export const OCR_MAX_PAGES = 10; // pictures sent at one time, both parts together

// ------------------------------------------------------------------ page ranges
export type RangeError = "badRange" | "tooManyPages" | "outOfBook" | "overlap";
export interface PageRange { from: number; to: number; count: number }
/** "8-9", "12", "8–9": book pages counted from 1. `numPages` (when known) is the last page of the PDF. */
export function parsePageRange(input: string, numPages?: number): ({ ok: true } & PageRange) | { ok: false; code: RangeError } {
  const m = /^\s*(\d{1,4})\s*(?:[-–—]\s*(\d{1,4}))?\s*$/.exec(input);
  if (!m) return { ok: false, code: "badRange" };
  const from = Number(m[1]), to = m[2] === undefined ? from : Number(m[2]);
  if (from < 1 || to < from) return { ok: false, code: "badRange" };
  if (to - from + 1 > OCR_MAX_PAGES) return { ok: false, code: "tooManyPages" };
  if (numPages !== undefined && to > numPages) return { ok: false, code: "outOfBook" };
  return { ok: true, from, to, count: to - from + 1 };
}
/** The two ranges together: at most 10 pages and no page in both (so a page can never be read as both parts). */
export function checkRanges(a: PageRange, b: PageRange): { ok: true } | { ok: false; code: RangeError } {
  if (a.count + b.count > OCR_MAX_PAGES) return { ok: false, code: "tooManyPages" };
  if (a.from <= b.to && b.from <= a.to) return { ok: false, code: "overlap" };
  return { ok: true };
}
export const formatRange = (r: PageRange) => (r.from === r.to ? String(r.from) : `${r.from}-${r.to}`);

// ------------------------------------------------------------------ the answers of Gemini
export const PAGE_KINDS = ["WORD_LIST", "STORY", "EXERCISE", "OTHER"] as const;
const pageInfo = z.object({ page: z.number().int().min(1).max(OCR_MAX_PAGES), kind: z.enum(PAGE_KINDS) });
const wordsReply = z.object({ pages: z.array(pageInfo).min(1).max(OCR_MAX_PAGES), words: z.array(z.unknown()).max(120) });
const storyReply = z.object({ pages: z.array(pageInfo).min(1).max(OCR_MAX_PAGES), sentences: z.array(z.unknown()).max(200) });
const wordItem = z.object({
  page: z.number().int().min(1).max(OCR_MAX_PAGES),
  word: z.string().trim().min(1).max(60).regex(/^[A-Za-z][A-Za-z' -]*$/, "a headword has letters only"),
  phonetic: z.string().trim().max(80).default(""),
  pos: z.string().trim().max(40).default(""),
});
const sentenceItem = z.object({
  page: z.number().int().min(1).max(OCR_MAX_PAGES),
  text: z.string().trim().min(8).max(800),
  bold: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

export interface OcrSentence { text: string; bold: string[] }
export type OcrCheck<T> = { ok: true; value: T; skipped: number[] } | { ok: false; code: "invalid" | "wrongPages"; message: string; pages?: number[] };

function checkPages(reply: { pages: { page: number; kind: string }[] }, count: number, want: "WORD_LIST" | "STORY"): { ok: true; good: Set<number>; skipped: number[] } | { ok: false; code: "invalid" | "wrongPages"; message: string; pages?: number[] } {
  const seen = new Set(reply.pages.map((p) => p.page));
  if (reply.pages.length !== count || seen.size !== count || [...seen].some((p) => p > count)) return { ok: false, code: "invalid", message: `"pages" must list each of the ${count} pictures exactly once` };
  const good = new Set(reply.pages.filter((p) => p.kind === want).map((p) => p.page));
  const skipped = reply.pages.filter((p) => p.kind !== want).map((p) => p.page);
  if (good.size === 0) return { ok: false, code: "wrongPages", message: `none of the pages is a ${want === "WORD_LIST" ? "WORD LIST" : "story"} page`, pages: skipped };
  return { ok: true, good, skipped };
}

/** The WORD LIST part: words, transcriptions and parts of speech, only from pages that Gemini itself classed as WORD_LIST. `skipped` = picture numbers that were something else. */
export function checkOcrWords(raw: unknown, count: number): OcrCheck<WordEntry[]> {
  const base = wordsReply.safeParse(raw);
  if (!base.success) return { ok: false, code: "invalid", message: 'reply must be {"pages":[{page,kind}], "words":[{page,word,phonetic,pos}]}' };
  const pg = checkPages(base.data, count, "WORD_LIST");
  if (!pg.ok) return pg;
  const out: WordEntry[] = [], seen = new Set<string>();
  for (const it of base.data.words) {
    const page = typeof (it as { page?: unknown })?.page === "number" ? (it as { page: number }).page : -1;
    if (!pg.good.has(page)) continue; // a word read from a page that is not a WORD LIST page is dropped, never mixed in
    const p = wordItem.safeParse(it);
    if (!p.success) return { ok: false, code: "invalid", message: `word: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    const key = p.data.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ word: p.data.word, phonetic: p.data.phonetic, pos: p.data.pos });
  }
  if (out.length === 0) return { ok: false, code: "invalid", message: "no words were read from the WORD LIST pages" };
  return { ok: true, value: out, skipped: pg.skipped };
}

const lower = (s: string) => s.toLowerCase().replace(/’/g, "'");
/** Bold/red words are kept only when they really stand in the sentence (whole word). */
function boldIn(text: string, bold: string[]): string[] {
  const toks = new Set((text.match(/[A-Za-z]+(?:[-'’][A-Za-z]+)*/g) ?? []).map(lower));
  const out: string[] = [];
  for (const b of bold) { const k = lower(b).replace(/^[^a-z]+|[^a-z]+$/g, ""); if (k && (toks.has(k) || (k.includes(" ") && lower(text).includes(k))) && !out.includes(k)) out.push(k); }
  return out;
}

/** The story part: whole sentences in reading order, each with the words printed in red or bold. */
export function checkOcrStory(raw: unknown, count: number): OcrCheck<OcrSentence[]> {
  const base = storyReply.safeParse(raw);
  if (!base.success) return { ok: false, code: "invalid", message: 'reply must be {"pages":[{page,kind}], "sentences":[{page,text,bold}]}' };
  const pg = checkPages(base.data, count, "STORY");
  if (!pg.ok) return pg;
  const out: OcrSentence[] = [];
  for (const it of base.data.sentences) {
    const page = typeof (it as { page?: unknown })?.page === "number" ? (it as { page: number }).page : -1;
    if (!pg.good.has(page)) continue;
    const p = sentenceItem.safeParse(it);
    if (!p.success) return { ok: false, code: "invalid", message: `sentence: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    const text = p.data.text.replace(/\s+/g, " ");
    out.push({ text, bold: boldIn(text, p.data.bold) });
  }
  if (out.length === 0) return { ok: false, code: "invalid", message: "no sentences were read from the story pages" };
  return { ok: true, value: out, skipped: pg.skipped };
}

// ------------------------------------------------------------------ choosing the sentences from two sources
export interface OcrSelection extends Selection {
  /** red/bold in the story but not in the WORD LIST */
  markedNotInList: string[];
  /** in the WORD LIST and found in the story, but never red/bold there */
  listNotMarked: string[];
}

/**
 * Same rule as for a text PDF (a sentence is taken when it holds a WORD LIST word), and the two sources are compared:
 * the WORD LIST words and the words printed in red/bold in the story. Every difference is returned for the report.
 */
export function selectOcrSentences(sentences: OcrSentence[], words: { word: string }[]): OcrSelection {
  const matchers = words.map((w) => matcherFor(w.word));
  const picked: Selection["sentences"] = [];
  const found = new Set<string>(), marked = new Set<string>(), markedNot = new Set<string>();
  for (const s of sentences) {
    const marks = findWords(s.text, matchers);
    for (const b of s.bold) {
      const hits = findWords(b, matchers);
      if (hits.length > 0) hits.forEach((h) => marked.add(h.word)); else markedNot.add(b);
    }
    if ((s.text.match(/[A-Za-z]+/g) ?? []).length < 3 || marks.length === 0) continue;
    const ws = [...new Set(marks.map((m) => m.word))];
    ws.forEach((w) => found.add(w));
    picked.push({ text: s.text, marks, words: ws });
  }
  return {
    sentences: picked, wordCount: words.length, foundWords: [...found], totalSentences: sentences.length,
    missingWords: words.map((w) => w.word).filter((w) => !found.has(w)),
    markedNotInList: [...markedNot],
    listNotMarked: [...found].filter((w) => !marked.has(w)),
  };
}
