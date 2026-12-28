import { splitSentences, type WordEntry } from "./picture-core";

/**
 * Scanned book, text side (pure code, no I/O). The browser reads the page pictures with Tesseract (English) and sends only the text.
 * Here that raw text is cut by rules:
 *   WORD LIST pages -> the new words: a line that starts with the word, then its transcription in [ ] and its part of speech (n., v., adj. ...)
 *   story pages     -> the title (kept apart, never a sentence) and the sentences
 * Example sentences, definitions and everything else are not taken.
 */

/** The line the browser puts before every page ("--- page 8 ---"): it is not text of the book. */
const PAGE_LINE = /^\s*-{2,}\s*page\s*\d+\s*-{2,}\s*$/i;

const POS = "n|v|adj|adv|prep|pron|conj|interj|det|art|num|aux|mod|phr";
// an OCR engine may read [ ] as ( ) { } or |, so all of them count as brackets
const OPEN = "[\\[\\(\\{|]";
const CLOSE = "[\\]\\)\\}|]";
const ENTRY = new RegExp(
  `^[^A-Za-z0-9]{0,4}(?:(?:\\d{1,3}\\s*[.):]?|[0-9lIO]{1,3}\\s*[.):])\\s*)?` + // an entry number: "12." "12)" "12" (or "l2." misread)
  `([A-Za-z][A-Za-z'’-]*(?:\\s+[A-Za-z][A-Za-z'’-]*){0,2})\\s*` + // the headword (up to three words, for "ice cream", "look after")
  `${OPEN}\\s*([^\\[\\]\\(\\)\\{\\}|]{1,70}?)\\s*${CLOSE}\\s*` + // the transcription in brackets
  `((?:${POS})\\b\\.?(?:\\s*[\\/,&]\\s*(?:${POS})\\b\\.?)*)`, // the part of speech: n.  v.  adj.  n./v.
  "i",
);
// two entries read on one line ("1. arrive [..] v. ... 2. boat [..] n. ...") are cut apart first
const NEXT_ENTRY = /\s(?=\d{1,3}\s*[.)]\s*[A-Za-z][A-Za-z'’ -]{0,40}?\s*[\[\(\{|])/;

export interface ScanWords { words: WordEntry[]; lines: number; skipped: number }

/** The new words of a WORD LIST page text. Only lines with a transcription in brackets AND a part of speech are words. */
export function parseScanWordList(text: string): ScanWords {
  const words: WordEntry[] = [], seen = new Set<string>();
  let lines = 0, skipped = 0;
  for (const physical of text.replace(/\r/g, "").split("\n")) {
    if (!physical.trim() || PAGE_LINE.test(physical)) continue;
    for (const line of physical.split(NEXT_ENTRY)) {
      lines++;
      const m = ENTRY.exec(line.trim());
      if (!m) { skipped++; continue; }
      const word = m[1]!.replace(/\s+/g, " ").trim();
      const key = word.toLowerCase();
      if (word.length < 2 || word.length > 40 || seen.has(key)) { if (!seen.has(key)) skipped++; continue; }
      seen.add(key);
      const pos = m[3]!.toLowerCase().replace(/\s+/g, "").replace(/([a-z])(?=[\/,&]|$)/g, "$1.").replace(/\.+/g, ".").replace(/[,&]/g, "/");
      words.push({ word, phonetic: `[${m[2]!.trim()}]`, pos });
    }
  }
  return { words, lines, skipped };
}

export interface ScanStory { title: string; body: string; sentences: string[] }

const JUNK_LINE = /^(?:\d{1,3}|unit\s*\d{1,3}|page\s*\d{1,3}|[-–—_=*.\s]{1,}|.{0,2})$/i;
const FOOTER = /essential english words|^book\s*\d+$|^www\./i;
const END_MARK = /[.!?…"”’')]$/;

/**
 * The text of the story pages: the title is cut off and kept apart, the rest is cut into sentences.
 * The title is a first paragraph of one short line (at most 8 words) without an end mark; page numbers, "Unit 3" and book footers are dropped.
 */
export function parseScanStory(raw: string): ScanStory {
  const text = raw.replace(/\r/g, "").split("\n").filter((l) => !PAGE_LINE.test(l)).join("\n").replace(/\t/g, " ").replace(/-\n(?=[a-z])/g, "").replace(/(^|\s)\|(?=\s|$)/g, "$1I");
  const paras: string[][] = [[]];
  for (const l of text.split("\n")) {
    const line = l.replace(/\s+/g, " ").trim();
    if (!line) { if (paras[paras.length - 1]!.length) paras.push([]); continue; }
    if (JUNK_LINE.test(line) || FOOTER.test(line)) continue;
    paras[paras.length - 1]!.push(line);
  }
  const body: string[][] = paras.filter((p) => p.length > 0);
  let title = "";
  const first = body[0];
  if (first && body.length > 1 && first.length === 1 && first[0]!.split(" ").length <= 8 && !END_MARK.test(first[0]!)) title = body.shift()![0]!;
  else if (first && body.length === 1 && first.length > 1 && first[0]!.split(" ").length <= 8 && !END_MARK.test(first[0]!) && /^[A-Z]/.test(first[1] ?? "")) title = first.shift()!; // title and text without a blank line between
  const joined = body.map((p) => p.join(" ")).join("\n\n");
  const sentences = splitSentences(joined).map((s) => s.text.replace(/\s+/g, " ").trim()).filter((s) => (s.match(/[A-Za-z]+/g) ?? []).length >= 2);
  return { title, body: sentences.join(" "), sentences };
}
