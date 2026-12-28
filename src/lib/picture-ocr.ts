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

// ------------------------------------------------------------------ the answers of Gemini (ONE page per call)
/** What Gemini thinks a page is. It is only a hint for a warning: the admin decides which part a page belongs to, so a "wrong" kind never rejects anything. */
export const PAGE_KINDS = ["WORD_LIST", "STORY", "EXERCISE", "OTHER"] as const;
export type PageKind = (typeof PAGE_KINDS)[number];
const pageKind = (raw: unknown): PageKind => { const k = String(raw ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_"); return (PAGE_KINDS as readonly string[]).includes(k) ? (k as PageKind) : "OTHER"; };

/** A WORD LIST needs at least this many words in all; fewer is treated as a bad read and the pages are read again (a unit has about 20). */
export const OCR_MIN_WORDS = 5;
/** A page that gave fewer words than this is read again when the total is too small. */
export const OCR_MIN_WORDS_PER_PAGE = 5;

const wordItem = z.object({
  word: z.string().trim().min(1).max(60).regex(/^[A-Za-z][A-Za-z' -]*$/, "a headword has letters only"),
  phonetic: z.string().trim().max(80).default(""),
  pos: z.string().trim().max(40).default(""),
});
const wordsPage = z.object({ kind: z.unknown().optional(), words: z.array(z.unknown()).max(80) });
const sentenceItem = z.object({
  text: z.string().trim().min(8).max(800),
  bold: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});
const storyPage = z.object({ kind: z.unknown().optional(), sentences: z.array(z.unknown()).max(120) });

export interface OcrSentence { text: string; bold: string[] }
export type PageRead<T> = { ok: true; kind: PageKind; value: T[] } | { ok: false; message: string };

/** One WORD LIST page: every bold headword with its transcription and part of speech. An empty page is a valid answer (the caller decides). */
export function checkOcrWordsPage(raw: unknown): PageRead<WordEntry> {
  const base = wordsPage.safeParse(raw);
  if (!base.success) return { ok: false, message: 'reply must be {"kind": ..., "words": [{"word","phonetic","pos"}]}' };
  const out: WordEntry[] = [], seen = new Set<string>();
  for (const it of base.data.words) {
    const p = wordItem.safeParse(it);
    if (!p.success) return { ok: false, message: `word: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    const key = p.data.word.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ word: p.data.word, phonetic: p.data.phonetic, pos: p.data.pos });
  }
  return { ok: true, kind: pageKind(base.data.kind), value: out };
}

const lower = (s: string) => s.toLowerCase().replace(/’/g, "'");
/** Bold/red words are kept only when they really stand in the sentence (whole word). */
function boldIn(text: string, bold: string[]): string[] {
  const toks = new Set((text.match(/[A-Za-z]+(?:[-'’][A-Za-z]+)*/g) ?? []).map(lower));
  const out: string[] = [];
  for (const b of bold) { const k = lower(b).replace(/^[^a-z]+|[^a-z]+$/g, ""); if (k && (toks.has(k) || (k.includes(" ") && lower(text).includes(k))) && !out.includes(k)) out.push(k); }
  return out;
}

/** One story page: the sentences in reading order, each with its bold/red words. */
export function checkOcrStoryPage(raw: unknown): PageRead<OcrSentence> {
  const base = storyPage.safeParse(raw);
  if (!base.success) return { ok: false, message: 'reply must be {"kind": ..., "sentences": [{"text","bold"}]}' };
  const out: OcrSentence[] = [];
  for (const it of base.data.sentences) {
    const p = sentenceItem.safeParse(it);
    if (!p.success) return { ok: false, message: `sentence: ${p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}` };
    const text = p.data.text.replace(/\s+/g, " ");
    out.push({ text, bold: boldIn(text, p.data.bold) });
  }
  return { ok: true, kind: pageKind(base.data.kind), value: out };
}

/** The story of several pages in one list. A sentence that runs over to the next page (no end mark, next one starts in lower case) is joined. */
export function joinStoryPages(pages: OcrSentence[][]): OcrSentence[] {
  const out: OcrSentence[] = [];
  let carry = false; // the last sentence of the previous page was left open
  for (const page of pages) {
    page.forEach((s, i) => {
      const last = out[out.length - 1];
      if (i === 0 && carry && last && /^[a-z]/.test(s.text)) { last.text = `${last.text} ${s.text}`; last.bold = [...new Set([...last.bold, ...s.bold])]; }
      else out.push({ text: s.text, bold: [...s.bold] });
    });
    if (page.length > 0) carry = !/[.!?…"”’')]$/.test(out[out.length - 1]!.text);
  }
  return out;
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
