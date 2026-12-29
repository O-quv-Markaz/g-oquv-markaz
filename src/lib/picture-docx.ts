import JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";
import { findWords, matcherFor, splitSentences, type WordEntry } from "./picture-core";
import type { OcrSelection } from "./picture-ocr";

/**
 * DOCX import (pure code: no database, no files). A book is ONE .docx made of units; every unit is
 *   a heading "UNIT n", a WORD LIST table (word, [transcription], part of speech, definition, example)
 *   and the story: a title paragraph and paragraphs where the new words are written in bold.
 * The file is read at XML level (word/document.xml, plus word/styles.xml) because the bold marks must be kept; mammoth-style
 * conversion to plain text would lose them. The .docx itself is never stored: only the text that is cut out here.
 */

export const DOCX_MAX_BYTES = 10 * 1024 * 1024; // the server takes the CLEANED file (the browser removes pictures, embeddings and fonts first)
const XML_MAX_CHARS = 60_000_000; // a document.xml bigger than this (after unzipping) is refused: a zip bomb is not a book
export const MIN_UNIT_WORDS = 5; // a WORD LIST usually has about 20 words; fewer than this is shown as a shortage in the report

export type DocxErrorCode = "notDocx" | "tooLarge" | "noUnits";
export type DocxFail = { ok: false; code: DocxErrorCode; seen?: string[] };
export type UnitIssue = "noWords" | "fewWords" | "noStory" | "noTitle" | "noBold" | "allBold" | "noPos" | "rowsSkipped" | "duplicate";

export interface StorySentence { text: string; bold: string[] }
export interface ParsedUnit {
  unit: number; heading: string;
  words: WordEntry[]; title: string; paragraphs: string[]; sentences: StorySentence[];
  issues: { code: UnitIssue; n?: number }[];
}
export interface ParsedDocx { units: ParsedUnit[]; missingUnits: number[]; ignoredBlocks: number }

// ------------------------------------------------------------------ XML -> blocks

type XNode = Record<string, unknown>;
const tagOf = (n: XNode) => Object.keys(n).find((k) => k !== ":@") ?? "";
const kids = (n: XNode): XNode[] => { const v = n[tagOf(n)]; return Array.isArray(v) ? (v as XNode[]) : []; };
const attrs = (n: XNode) => ((n[":@"] ?? {}) as Record<string, string>);
const find = (nodes: XNode[], tag: string) => nodes.find((n) => tagOf(n) === tag);

const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "", trimValues: false, parseTagValue: false, parseAttributeValue: false, processEntities: true, ignoreDeclaration: true });

interface StyleInfo { bold?: boolean; basedOn?: string; heading: boolean }
type Styles = Map<string, StyleInfo>;

/** `<w:b/>` or `<w:b w:val="1"/>` is bold; `w:val` 0 / false / off is not; a missing element says nothing. */
function boldOf(rPr: XNode | undefined): boolean | undefined {
  if (!rPr) return undefined;
  const b = find(kids(rPr), "w:b");
  if (!b) return undefined;
  const v = (attrs(b)["w:val"] ?? "").toLowerCase();
  return !(v === "0" || v === "false" || v === "off");
}

function readStyles(xml: string | null): Styles {
  const out: Styles = new Map();
  if (!xml) return out;
  const root = find(parser.parse(xml) as XNode[], "w:styles");
  for (const s of root ? kids(root) : []) {
    if (tagOf(s) !== "w:style") continue;
    const id = attrs(s)["w:styleId"]; if (!id) continue;
    const k = kids(s);
    const name = attrs(find(k, "w:name") ?? {})["w:val"] ?? "";
    out.set(id, { bold: boldOf(find(k, "w:rPr")), basedOn: attrs(find(k, "w:basedOn") ?? {})["w:val"], heading: /^(heading\s*\d|title|subtitle)/i.test(name) || /^(heading\d|title)/i.test(id) });
  }
  return out;
}
function styleBold(styles: Styles, id: string | undefined): boolean | undefined {
  for (let i = 0, cur = id; cur && i < 8; i++) {
    const s = styles.get(cur); if (!s) return undefined;
    if (s.bold !== undefined) return s.bold;
    cur = s.basedOn;
  }
  return undefined;
}
const styleHeading = (styles: Styles, id: string | undefined) => !!id && (styles.get(id)?.heading ?? /^(heading\d|title)/i.test(id));

interface Para { kind: "p"; text: string; bold: boolean[]; heading: boolean }
interface Table { kind: "t"; rows: string[][] }
type Block = Para | Table;

function textOfRun(run: XNode[]): string {
  let s = "";
  for (const c of run) {
    const t = tagOf(c);
    if (t === "w:t") s += kids(c).map((x) => String((x as XNode)["#text"] ?? "")).join("");
    else if (t === "w:tab" || t === "w:br" || t === "w:cr") s += " ";
    else if (t === "w:noBreakHyphen") s += "-";
  }
  return s;
}

function readPara(p: XNode, styles: Styles): Para {
  const k = kids(p), pPr = find(k, "w:pPr");
  const pStyle = attrs(find(pPr ? kids(pPr) : [], "w:pStyle") ?? {})["w:val"];
  const paraBold = styleBold(styles, pStyle);
  let text = ""; const bold: boolean[] = [];
  const walk = (nodes: XNode[]) => {
    for (const n of nodes) {
      const t = tagOf(n);
      if (t === "w:r") {
        const rk = kids(n), rPr = find(rk, "w:rPr"), rk2 = rPr ? kids(rPr) : [];
        if (find(rk2, "w:vanish")) continue; // hidden text is not part of the book
        const own = boldOf(rPr) ?? styleBold(styles, attrs(find(rk2, "w:rStyle") ?? {})["w:val"]) ?? paraBold ?? false;
        const s = textOfRun(rk);
        text += s; for (let i = 0; i < s.length; i++) bold.push(own);
      } else if (t === "w:hyperlink" || t === "w:ins" || t === "w:smartTag" || t === "w:sdt" || t === "w:sdtContent" || t === "w:fldSimple") walk(kids(n));
      // w:del (deleted text), w:pPr, bookmarks, comments ... are skipped
    }
  };
  walk(k);
  return { kind: "p", text, bold, heading: styleHeading(styles, pStyle) };
}

function readTable(t: XNode, styles: Styles): Table {
  const rows: string[][] = [];
  for (const tr of kids(t)) {
    if (tagOf(tr) !== "w:tr") continue;
    const cells: string[] = [];
    for (const tc of kids(tr)) {
      if (tagOf(tc) !== "w:tc") continue;
      const parts: string[] = [];
      const collect = (nodes: XNode[]) => { for (const n of nodes) { if (tagOf(n) === "w:p") { const x = readPara(n, styles).text.replace(/\s+/g, " ").trim(); if (x) parts.push(x); } else if (tagOf(n) === "w:tbl") collect(kids(n).flatMap((r) => kids(r))); } };
      collect(kids(tc));
      cells.push(parts.join(" "));
    }
    rows.push(cells);
  }
  return { kind: "t", rows };
}

function blocksOf(xml: string, styles: Styles): Block[] {
  const doc = find(parser.parse(xml) as XNode[], "w:document");
  const body = doc ? find(kids(doc), "w:body") : undefined;
  const out: Block[] = [];
  const walk = (nodes: XNode[]) => {
    for (const n of nodes) {
      const t = tagOf(n);
      if (t === "w:p") out.push(readPara(n, styles));
      else if (t === "w:tbl") out.push(readTable(n, styles));
      else if (t === "w:sdt") { const c = find(kids(n), "w:sdtContent"); if (c) walk(kids(c)); }
    }
  };
  walk(body ? kids(body) : []);
  return out;
}

// ------------------------------------------------------------------ the WORD LIST table row -> a word

const POS_NAMES: Record<string, string> = { noun: "n", verb: "v", adjective: "adj", adverb: "adv", preposition: "prep", pronoun: "pron", conjunction: "conj", interjection: "interj", determiner: "det", article: "art", numeral: "num", phrase: "phr", phrasal: "phr" };
const POS_ABBR = "n|v|adj|adv|prep|pron|conj|interj|det|art|num|aux|mod|phr";
const POS_ANY = `(?:${POS_ABBR}|${Object.keys(POS_NAMES).join("|")})`;
const POS_LEAD = new RegExp(`^[\\s(]*(${POS_ANY})\\b\\.?\\)?((?:\\s*[\\/,&]\\s*(?:${POS_ANY})\\b\\.?)*)`, "i");
const BRACKET = /[\[［]\s*([^\]］\[［]{1,80}?)\s*[\]］]/;

function normPos(raw: string): string {
  return raw.toLowerCase().split(/[\/,&]/).map((x) => x.replace(/[^a-z]/g, "")).filter(Boolean).map((x) => (POS_NAMES[x] ?? x) + ".").join("/");
}
function leadingPos(text: string): string {
  const m = POS_LEAD.exec(text);
  return m ? normPos(m[1]! + m[2]!) : "";
}

export interface RowRead { word?: WordEntry; noPos?: boolean }
/** One row of the table: the cell with `[transcription]` gives the word (before it, or the cell in front) and the part of speech (after it, or a cell after). */
export function parseWordRow(cells: string[]): RowRead {
  const c = cells.map((x) => x.replace(/\s+/g, " ").trim());
  const k = c.findIndex((x) => BRACKET.test(x));
  if (k < 0) return {};
  const m = BRACKET.exec(c[k]!)!;
  let before = c[k]!.slice(0, m.index).trim(), after = c[k]!.slice(m.index + m[0].length).trim();
  if (!before) before = [...c.slice(0, k)].reverse().find(Boolean) ?? "";
  const word = before.replace(/^[^A-Za-z]{0,6}(?:\d{1,3}\s*[.):]\s*)?/, "").replace(/[\s:;,.-]+$/, "").trim();
  if (!/^[A-Za-z][A-Za-z'’ -]{0,38}$/.test(word)) return {};
  let pos = leadingPos(after);
  for (let i = k + 1; !pos && i < c.length; i++) pos = leadingPos(c[i]!);
  for (let i = 0; !pos && i < k; i++) { const only = new RegExp(`^${POS_ANY}\\b\\.?(?:\\s*[\\/,&]\\s*${POS_ANY}\\b\\.?)*$`, "i"); if (only.test(c[i]!)) pos = normPos(c[i]!); }
  after = "";
  return { word: { word: word.replace(/\s+/g, " "), phonetic: `[${m[1]!.trim()}]`, pos }, noPos: !pos };
}

/**
 * A row of the table gives one word, or several: when more than one cell of the row holds a `[transcription]` every such cell is an entry of its own
 * (a table with 3 columns of words); a cell is `word [transcription]`, then on the next line the part of speech and the definition, then the example.
 */
export function parseWordCells(cells: string[]): RowRead[] {
  const withBracket = cells.filter((c) => BRACKET.test(c));
  if (withBracket.length <= 1) { const r = parseWordRow(cells); return r.word ? [r] : []; }
  return withBracket.map((c) => parseWordRow([c])).filter((r) => r.word);
}

const HEADER_ROW = /\b(word|pronunciation|transcription|definition|meaning|example|part of speech|translation)\b/i;

// ------------------------------------------------------------------ units

const UNIT_HEADING = /^\W{0,4}unit\s*[-–—:.]?\s*(\d{1,3})\b(?![.!?]\s+\w)/i;
function unitNumber(text: string): number | null {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length > 70 || BRACKET.test(t)) return null;
  const m = UNIT_HEADING.exec(t);
  return m ? Number(m[1]) : null;
}
const isWordListLabel = (t: string) => /^\W*word\s*list\W*$/i.test(t.trim());
const isJunkPara = (t: string) => !t.trim() || /^\W*\d{1,3}\W*$/.test(t) || isWordListLabel(t);

/** The letters of a sentence with the bold phrases: neighbouring bold words (only blanks between) make one phrase. */
function boldPhrases(text: string, mask: boolean[], from: number): string[] {
  const out: string[] = []; let cur: { s: number; e: number } | null = null;
  for (const m of text.matchAll(/[A-Za-z][A-Za-z'’-]*/g)) {
    const s = m.index!, e = s + m[0].length;
    let isBold = false; for (let i = s; i < e; i++) if (mask[from + i]) { isBold = true; break; }
    if (isBold) { if (cur && /^\s*$/.test(text.slice(cur.e, s))) cur.e = e; else { if (cur) out.push(text.slice(cur.s, cur.e)); cur = { s, e }; } }
    else if (cur) { out.push(text.slice(cur.s, cur.e)); cur = null; }
  }
  if (cur) out.push(text.slice(cur.s, cur.e));
  return out.map((x) => x.replace(/^['’-]+|['’-]+$/g, "")).filter(Boolean);
}

/** Paragraph text and bold marks with the blanks folded (the bold flags stay with their letters). */
function foldBlanks(p: Para): { text: string; mask: boolean[] } {
  let text = ""; const mask: boolean[] = [];
  for (let i = 0; i < p.text.length; i++) {
    const ch = p.text[i]!;
    if (/\s/.test(ch)) { if (text && !text.endsWith(" ")) { text += " "; mask.push(false); } } else { text += ch; mask.push(p.bold[i] ?? false); }
  }
  if (text.endsWith(" ")) { text = text.slice(0, -1); mask.pop(); }
  return { text, mask };
}

function readStory(paras: Para[]): { title: string; paragraphs: string[]; sentences: StorySentence[]; allBold: boolean; anyBold: boolean } {
  const live = paras.filter((p) => !isJunkPara(p.text));
  let title = "";
  const first = live[0];
  if (first) {
    const t = first.text.replace(/\s+/g, " ").trim();
    if (first.heading || (t.split(" ").length <= 10 && !/[.!…]["”’)]*$/.test(t) && live.length > 1)) title = t;
  }
  const body = title ? live.slice(1) : live;
  let letters = 0, boldLetters = 0;
  const folded = body.map((p) => foldBlanks(p));
  for (const f of folded) for (let i = 0; i < f.text.length; i++) if (/[A-Za-z]/.test(f.text[i]!)) { letters++; if (f.mask[i]) boldLetters++; }
  const allBold = letters > 0 && boldLetters / letters > 0.6; // a story written all in bold says nothing: the marks are not used
  const sentences: StorySentence[] = [], paragraphs: string[] = [];
  for (const f of folded) {
    if (!f.text) continue;
    paragraphs.push(f.text);
    for (const s of splitSentences(f.text)) sentences.push({ text: s.text, bold: allBold ? [] : boldPhrases(s.text, f.mask, s.start) });
  }
  return { title, paragraphs, sentences, allBold, anyBold: boldLetters > 0 && !allBold };
}

const isTrackRow = (cells: string[]) => /^\s*track\b/i.test(cells.filter(Boolean).join(" "));
/** A heading row is short: a few small cells, e.g. "UNIT" | "1" | "" | "WORD LIST" (the number may stand in a cell of its own). */
const isHeadingRow = (cells: string[]) => { const c = cells.filter((x) => x.trim()); return c.length > 0 && c.length <= 6 && c.every((x) => x.trim().length <= 40); };

export function parseBlocks(blocks: Block[]): ParsedDocx {
  const units: ParsedUnit[] = [];
  type Raw = { unit: number; heading: string; tables: Table[]; tail: Para[]; dupOf?: number };
  const raw: Raw[] = [];
  let cur = null as Raw | null, ignored = 0;
  const seen = new Set<number>();
  const open = (n: number, heading: string) => { cur = { unit: n, heading, tables: [], tail: [], dupOf: seen.has(n) ? n : undefined }; seen.add(n); raw.push(cur); };
  for (const b of blocks) {
    if (b.kind === "p") {
      const n = unitNumber(b.text);
      if (n !== null) { open(n, b.text.replace(/\s+/g, " ").trim()); continue; }
      if (!cur) { ignored++; continue; }
      cur.tail.push(b);
    } else {
      // a small table with only "Track 1-1" rows (or nothing at all) is skipped as a whole: it must not cut the unit in two
      if (b.rows.every((r) => isTrackRow(r) || r.every((c) => !c.trim()))) continue;
      // a unit heading may also be the first row of the table (one merged cell "UNIT 1"); the rows after it belong to that unit
      let rows: string[][] = [];
      const flush = () => { if (cur && rows.length) { cur.tables.push({ kind: "t", rows }); cur.tail = []; } rows = []; };
      for (const r of b.rows) {
        if (isTrackRow(r)) continue; // "Track 1-1": a note about the audio, not part of the book
        const joined = r.filter(Boolean).join(" ").replace(/\s+/g, " ");
        const n = isHeadingRow(r) ? unitNumber(joined) : null;
        if (n !== null) { flush(); open(n, joined); } else if (cur) rows.push(r); else ignored++;
      }
      flush();
    }
  }
  for (const u of raw) {
    const issues: ParsedUnit["issues"] = [];
    const words: WordEntry[] = []; const have = new Set<string>(); let noPos = 0, skipped = 0;
    for (const t of u.tables) t.rows.forEach((row, i) => {
      if (row.every((c) => !c.trim())) return;
      const found = parseWordCells(row);
      if (found.length === 0) { if (!(i === 0 && HEADER_ROW.test(row.join(" "))) && !isWordListLabel(row.join(" "))) skipped++; return; }
      for (const r of found) {
        const key = r.word!.word.toLowerCase(); if (have.has(key)) continue;
        have.add(key); words.push(r.word!); if (r.noPos) noPos++;
      }
    });
    const story = readStory(u.tail);
    if (u.dupOf !== undefined) issues.push({ code: "duplicate" });
    if (words.length === 0) issues.push({ code: "noWords" }); else if (words.length < MIN_UNIT_WORDS) issues.push({ code: "fewWords", n: words.length });
    if (story.sentences.length === 0) issues.push({ code: "noStory" });
    else {
      if (!story.title) issues.push({ code: "noTitle" });
      if (story.allBold) issues.push({ code: "allBold" }); else if (!story.anyBold) issues.push({ code: "noBold" });
    }
    if (noPos) issues.push({ code: "noPos", n: noPos });
    if (skipped) issues.push({ code: "rowsSkipped", n: skipped });
    units.push({ unit: u.unit, heading: u.heading, words, title: story.title, paragraphs: story.paragraphs, sentences: story.sentences, issues });
  }
  const nums = [...new Set(units.map((u) => u.unit))].sort((a, b) => a - b);
  const missing: number[] = [];
  for (let n = (nums[0] ?? 1) + 1; n < (nums[nums.length - 1] ?? 0); n++) if (!seen.has(n)) missing.push(n);
  return { units, missingUnits: missing, ignoredBlocks: ignored };
}

/**
 * The first 10 short texts of the file, as they stand (¶ = a paragraph, ▦ = a table row with its cells joined by " | ").
 * Shown when no unit was found, so the admin can see where the file differs from what was expected.
 */
export function firstTexts(blocks: Block[], max = 10): string[] {
  const out: string[] = [];
  const add = (mark: string, text: string) => { const t = text.replace(/\s+/g, " ").trim(); if (t.replace(/[|\s]/g, "") && t.length <= 90 && out.length < max) out.push(`${mark} ${t}`); };
  for (const b of blocks) {
    if (out.length >= max) break;
    if (b.kind === "p") add("¶", b.text);
    else for (const r of b.rows) add("▦", r.map((c) => c.replace(/\s+/g, " ").trim()).join(" | "));
  }
  return out;
}

/** Reads a .docx (a zip with word/document.xml). Nothing is written anywhere. */
export async function parseDocx(buf: Buffer): Promise<{ ok: true; value: ParsedDocx } | DocxFail> {
  if (buf.length > DOCX_MAX_BYTES) return { ok: false, code: "tooLarge" };
  if (buf.length < 4 || buf[0] !== 0x50 || buf[1] !== 0x4b) return { ok: false, code: "notDocx" };
  let zip: JSZip;
  try { zip = await JSZip.loadAsync(buf); } catch { return { ok: false, code: "notDocx" }; }
  const docFile = zip.file("word/document.xml");
  if (!docFile) return { ok: false, code: "notDocx" };
  const size = (f: unknown) => ((f as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0);
  if (size(docFile) > XML_MAX_CHARS) return { ok: false, code: "tooLarge" };
  try {
    const xml = await docFile.async("string");
    if (xml.length > XML_MAX_CHARS) return { ok: false, code: "tooLarge" };
    const st = zip.file("word/styles.xml");
    const styles = readStyles(st && size(st) < 5_000_000 ? await st.async("string") : null);
    const blocks = blocksOf(xml, styles);
    const value = parseBlocks(blocks);
    return value.units.length === 0 ? { ok: false, code: "noUnits", seen: firstTexts(blocks) } : { ok: true, value };
  } catch { return { ok: false, code: "notDocx" }; }
}

// ------------------------------------------------------------------ choosing the sentences: the two sources

/**
 * A sentence is taken when a word written in bold in the story is a WORD LIST word. The two sources are compared for the report:
 * bold words that are not in the list, and list words that are in the story but never bold. A story without any bold
 * (formatting lost) falls back to the WORD LIST alone, and the report says so.
 */
export function selectDocxSentences(sentences: StorySentence[], words: { word: string }[]): OcrSelection & { boldMissing: boolean } {
  const matchers = words.map((w) => matcherFor(w.word));
  const picked: OcrSelection["sentences"] = [], boldFound = new Set<string>(), inText = new Set<string>(), markedNot = new Set<string>();
  const info = sentences.map((s) => {
    const all = findWords(s.text, matchers);
    const boldWords = new Set<string>();
    for (const b of s.bold) { const hits = findWords(b, matchers); if (hits.length) hits.forEach((h) => { boldWords.add(h.word); boldFound.add(h.word); }); else markedNot.add(b); }
    all.forEach((m) => inText.add(m.word));
    return { s, all, boldWords };
  });
  const boldMissing = boldFound.size === 0;
  const got = new Set<string>();
  for (const { s, all, boldWords } of info) {
    if ((s.text.match(/[A-Za-z]+/g) ?? []).length < 3) continue;
    const use = boldMissing ? all : all.filter((m) => boldWords.has(m.word));
    if (use.length === 0) continue;
    const ws = [...new Set(use.map((m) => m.word))];
    ws.forEach((w) => got.add(w));
    picked.push({ text: s.text, marks: use, words: ws });
  }
  return {
    sentences: picked, wordCount: words.length, foundWords: [...got], totalSentences: sentences.length,
    missingWords: words.map((w) => w.word).filter((w) => !got.has(w)),
    markedNotInList: [...markedNot],
    listNotMarked: boldMissing ? [] : [...inText].filter((w) => !boldFound.has(w)),
    boldMissing,
  };
}
