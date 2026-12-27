import { z } from "zod";

/**
 * "Picture story" (Rasmli hikoya): the pure parts. Nothing here touches the database, the network or the file system.
 *  1. parseBook          page texts of a book PDF -> units (word list + story)
 *  2. selectSentences    story + word list -> the sentences that contain a new word (with the exact positions to highlight)
 *  3. variant JSON       strict validation of what the language model returns
 *  4. shuffleOptions     the order of the four pictures shown to a student
 */

// ------------------------------------------------------------------ book -> units

export interface WordEntry { word: string; phonetic: string; pos: string }
export interface ParsedUnit { unit: number; wordListText: string; storyText: string; words: WordEntry[]; warnings: string[] }
export interface ParsedBook { units: ParsedUnit[]; warnings: string[] }

/** Fewer letters than this per page on average = no text layer (a scan). */
export const MIN_TEXT_CHARS = 200;
export function looksScanned(pages: string[]): boolean {
  const total = pages.reduce((n, p) => n + p.replace(/\s+/g, "").length, 0);
  return pages.length === 0 || total < MIN_TEXT_CHARS || total / pages.length < 40;
}

const POS = "n|v|adj|adv|prep|pron|conj|interj|det|art|num|abbr|phr";
const HEAD = "[A-Za-z][A-Za-z'’-]*(?:\\s[A-Za-z][A-Za-z'’-]*){0,2}?";
const NUMBERED = new RegExp(`(?<![\\w])(\\d{1,3})\\s*[.)]\\s*(${HEAD})\\s*(?:[\\[/(]([^\\]/)]{1,40})[\\]/)])?\\s*\\(?\\b(${POS})\\b\\.?\\)?`, "gi");
const PLAIN = new RegExp(`^\\s*(${HEAD})\\s*(?:[\\[/]([^\\]/)]{1,40})[\\]/])?\\s*\\(?\\b(${POS})\\b(?:\\.|\\))`, "i");
const POS_NAME: Record<string, string> = { n: "noun", v: "verb", adj: "adj", adv: "adv", prep: "prep", pron: "pron", conj: "conj", interj: "interj", det: "det", art: "art", num: "num", abbr: "abbr", phr: "phrase" };

/** Entries like `1. arrive [əráiv] v.` / `boat /bəʊt/ n.` of a WORD LIST page. Duplicates are dropped. */
export function parseWordList(text: string): WordEntry[] {
  const out = new Map<string, WordEntry>();
  const add = (word: string, phonetic: string | undefined, pos: string) => {
    const w = word.trim().replace(/\s+/g, " ").toLowerCase();
    if (w.length < 2 || out.has(w)) return;
    out.set(w, { word: w, phonetic: (phonetic ?? "").trim(), pos: POS_NAME[pos.toLowerCase()] ?? pos.toLowerCase() });
  };
  for (const m of text.matchAll(NUMBERED)) add(m[2]!, m[3], m[4]!);
  if (out.size < 3) for (const line of text.split(/\n/)) { const m = PLAIN.exec(line); if (m) add(m[1]!, m[2], m[3]!); }
  return [...out.values()];
}

const UNIT_LINE = /^\s*unit\s+(\d{1,3})\b/i;
const WORD_LIST_MARK = /word\s*list/i;

/** Splits the page texts of a book into units. Cover / contents pages (before the first unit, or a page listing many units) are ignored. */
export function parseBook(pages: string[]): ParsedBook {
  type Draft = { unit: number; pages: string[] };
  const drafts: Draft[] = [];
  let cur: Draft | null = null;
  for (const raw of pages) {
    const lines = raw.split(/\n/);
    const heads = lines.map((l) => UNIT_LINE.exec(l)?.[1]).filter((x): x is string => !!x).map(Number);
    const distinct = new Set(heads);
    if (distinct.size >= 3) continue; // a table of contents
    const first = lines.map((l) => UNIT_LINE.exec(l)?.[1]).find((x) => x) ;
    if (first && Number(first) > 0 && (!cur || cur.unit !== Number(first))) { cur = { unit: Number(first), pages: [] }; drafts.push(cur); }
    if (cur) cur.pages.push(raw);
  }
  const warnings: string[] = [];
  const units: ParsedUnit[] = [];
  const seen = new Set<number>();
  for (const d of drafts) {
    if (seen.has(d.unit)) { warnings.push(`unit ${d.unit} appears twice: the later part is ignored`); continue; }
    const w: string[] = [];
    const isList = d.pages.map((p) => WORD_LIST_MARK.test(p) || parseWordList(p).length >= 3);
    const last = isList.lastIndexOf(true);
    let wordListText = "", storyText = "";
    if (last < 0) { storyText = d.pages.join("\n"); w.push("noWordList"); }
    else {
      const first = isList.indexOf(true);
      wordListText = d.pages.slice(first, last + 1).join("\n");
      storyText = d.pages.slice(last + 1).join("\n");
      if (!storyText.trim()) w.push("noStory");
    }
    const words = parseWordList(wordListText);
    if (last >= 0 && words.length === 0) w.push("noWords");
    units.push({ unit: d.unit, wordListText: clean(wordListText), storyText: cleanStory(storyText), words, warnings: w });
    seen.add(d.unit);
  }
  if (units.length === 0) warnings.push("noUnits");
  return { units, warnings };
}

function clean(t: string) { return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(); }
/** The story without the page numbers and running "Unit N" headers that PDF text carries along. */
function cleanStory(t: string) {
  const lines = t.split(/\n/).filter((l) => !UNIT_LINE.test(l) && !/^\s*\d{1,3}\s*$/.test(l));
  return clean(lines.join("\n"));
}

// ------------------------------------------------------------------ story -> sentences

const ABBR = new Set(["mr", "mrs", "ms", "dr", "st", "prof", "sr", "jr", "vs", "etc", "no", "mt", "gen", "col", "capt", "lt", "sgt", "rev", "hon"]);

export interface Sentence { text: string; start: number }

/** Joins hard-wrapped lines of a paragraph, then cuts at . ! ? followed by a capital letter (not after Mr. / Dr. / an initial). */
export function splitSentences(story: string): Sentence[] {
  const paras = story.replace(/-\n(?=[a-z])/g, "").split(/\n\s*\n/).map((p) => p.replace(/\s*\n\s*/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const out: Sentence[] = [];
  let offset = 0;
  for (const p of paras) {
    let from = 0;
    const re = /[.!?]+["'”’)]*\s+(?=["'“‘(]?[A-Z0-9])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(p))) {
      const before = p.slice(from, m.index).split(/\s+/).pop()!.toLowerCase().replace(/[^a-z]/g, "");
      if (m[0].startsWith(".") && (ABBR.has(before) || /^[a-z]$/.test(before))) continue;
      const text = p.slice(from, m.index + m[0].trimEnd().length).trim();
      if (text) out.push({ text, start: offset + from });
      from = m.index + m[0].length;
    }
    const rest = p.slice(from).trim();
    if (rest) out.push({ text: rest, start: offset + from });
    offset += p.length + 1;
  }
  return out;
}

// ------------------------------------------------------------------ word forms and matching

const IRREGULAR: Record<string, string[]> = {
  be: ["am", "is", "are", "was", "were", "been", "being"], go: ["goes", "went", "gone", "going"], have: ["has", "had", "having"], do: ["does", "did", "done", "doing"],
  buy: ["bought"], bring: ["brought"], catch: ["caught"], teach: ["taught"], think: ["thought"], fight: ["fought"], seek: ["sought"],
  come: ["came"], become: ["became"], run: ["ran"], eat: ["ate", "eaten"], drink: ["drank", "drunk"], begin: ["began", "begun"], swim: ["swam", "swum"], sing: ["sang", "sung"],
  give: ["gave", "given"], take: ["took", "taken"], see: ["saw", "seen"], write: ["wrote", "written"], speak: ["spoke", "spoken"], break: ["broke", "broken"],
  choose: ["chose", "chosen"], drive: ["drove", "driven"], ride: ["rode", "ridden"], rise: ["rose", "risen"], wake: ["woke", "woken"], steal: ["stole", "stolen"],
  fall: ["fell", "fallen"], forget: ["forgot", "forgotten"], get: ["got", "gotten"], find: ["found"], make: ["made"], say: ["said"], tell: ["told"], sell: ["sold"],
  leave: ["left"], lose: ["lost"], meet: ["met"], pay: ["paid"], send: ["sent"], spend: ["spent"], stand: ["stood"], understand: ["understood"], win: ["won"],
  keep: ["kept"], sleep: ["slept"], feel: ["felt"], build: ["built"], hold: ["held"], know: ["knew", "known"], grow: ["grew", "grown"], throw: ["threw", "thrown"], fly: ["flew", "flown"],
  child: ["children"], man: ["men"], woman: ["women"], person: ["people"], foot: ["feet"], tooth: ["teeth"], mouse: ["mice"], leaf: ["leaves"], knife: ["knives"], wife: ["wives"], life: ["lives"],
  good: ["better", "best"], bad: ["worse", "worst"], hide: ["hid", "hidden"], shake: ["shook", "shaken"], sit: ["sat"], lead: ["led"], read: ["read"], put: ["put"], cut: ["cut"], set: ["set"],
};
const VOWELS = "aeiou";
const isC = (c: string | undefined) => !!c && /[a-z]/.test(c) && !VOWELS.includes(c);

/** All inflected spellings of ONE word (arrive -> arrives, arrived, arriving; boat -> boats; stop -> stopped, stopping; carry -> carried). */
export function inflect(w: string): Set<string> {
  const s = new Set<string>([w]);
  const last = w.at(-1), prev = w.at(-2), prev2 = w.at(-3);
  const add = (...x: string[]) => x.forEach((y) => s.add(y));
  if (/(s|x|z|ch|sh|o)$/.test(w)) add(w + "es"); else if (last === "y" && isC(prev)) add(w.slice(0, -1) + "ies"); else add(w + "s");
  if (last === "e") add(w + "d", w.slice(0, -1) + "ing", w + "r", w + "st");
  else if (last === "y" && isC(prev)) add(w.slice(0, -1) + "ied", w + "ing", w.slice(0, -1) + "ier", w.slice(0, -1) + "iest");
  else add(w + "ed", w + "ing", w + "er", w + "est");
  if (w.endsWith("ie")) add(w.slice(0, -2) + "ying");
  if (w.length >= 3 && isC(last) && !"wxy".includes(last!) && VOWELS.includes(prev ?? "") && isC(prev2)) add(w + last + "ed", w + last + "ing", w + last + "er", w + last + "est");
  if (w.endsWith("ic")) add(w + "ked", w + "king");
  for (const x of IRREGULAR[w] ?? []) add(x);
  return s;
}

export interface Matcher { word: string; seqs: string[][] }

/** A headword may be several words ("ice cream", "look after"): the first and the last word are inflected, the rest must match as written. */
export function matcherFor(word: string): Matcher {
  const parts = word.toLowerCase().replace(/’/g, "'").split(/\s+/).filter(Boolean);
  if (parts.length === 1) return { word, seqs: [...inflect(parts[0]!)].map((f) => [f]) };
  const firsts = inflect(parts[0]!), lasts = inflect(parts.at(-1)!), mid = parts.slice(1, -1);
  const seqs: string[][] = [];
  for (const f of firsts) seqs.push([f, ...mid, parts.at(-1)!]);
  for (const l of lasts) seqs.push([parts[0]!, ...mid, l]);
  return { word, seqs };
}

const TOKEN = /[A-Za-z]+(?:[-'’][A-Za-z]+)*/g;
export interface Mark { word: string; start: number; end: number }

/**
 * Whole words only: "boat" matches boat / boats / boat's, never "boathouse", "boat-house" or "boating-trip".
 * Returns every new word found in the sentence, with the character range of the spelling used (to highlight it).
 */
export function findWords(sentence: string, matchers: Matcher[]): Mark[] {
  const toks = [...sentence.matchAll(TOKEN)].map((m) => ({ t: m[0].toLowerCase().replace(/’/g, "'"), start: m.index!, end: m.index! + m[0].length }));
  const marks: Mark[] = [];
  for (const mt of matchers) {
    for (const seq of mt.seqs) {
      for (let i = 0; i + seq.length <= toks.length; i++) {
        if (seq.every((x, k) => same(toks[i + k]!.t, x))) { marks.push({ word: mt.word, start: toks[i]!.start, end: toks[i + seq.length - 1]!.end }); }
      }
    }
  }
  // one mark per place: when two spellings cover the same range keep the first; sort by position
  const uniq = new Map<string, Mark>();
  for (const m of marks) { const k = `${m.start}-${m.end}-${m.word}`; if (!uniq.has(k)) uniq.set(k, m); }
  return [...uniq.values()].sort((a, b) => a.start - b.start);
}
const same = (token: string, form: string) => token === form || token === form + "'s" || token === form + "s'";

export interface PickedSentence { text: string; marks: Mark[]; words: string[] }
export interface Selection { sentences: PickedSentence[]; wordCount: number; foundWords: string[]; missingWords: string[]; totalSentences: number }

/** Keeps only the sentences with at least one new word. `missingWords` are new words that appear nowhere in the story. */
export function selectSentences(story: string, words: { word: string }[]): Selection {
  const matchers = words.map((w) => matcherFor(w.word));
  const all = splitSentences(story);
  const picked: PickedSentence[] = [];
  const found = new Set<string>();
  for (const s of all) {
    if ((s.text.match(TOKEN) ?? []).length < 3) continue;
    const marks = findWords(s.text, matchers);
    if (marks.length === 0) continue;
    const ws = [...new Set(marks.map((m) => m.word))];
    ws.forEach((w) => found.add(w));
    picked.push({ text: s.text, marks, words: ws });
  }
  return { sentences: picked, wordCount: words.length, foundWords: [...found], missingWords: words.map((w) => w.word).filter((w) => !found.has(w)), totalSentences: all.length };
}

// ------------------------------------------------------------------ language-model answer

export const DIFF_KINDS = ["PLACE", "TIME", "PERSON", "ACTION"] as const;
export type DiffKind = (typeof DIFF_KINDS)[number];

const text = (max: number) => z.string().trim().min(2).max(max);
const optionSchema = z.object({
  kind: z.enum(["CORRECT", ...DIFF_KINDS]),
  text: text(240),
  imagePrompt: text(500),
  note: z.string().trim().max(200).default(""),
});
export const itemSchema = z.object({
  index: z.number().int().min(0),
  question: text(200),
  /** The big picture of the sentence: its own scene, different from every variant picture. */
  scenePrompt: text(500),
  options: z.array(optionSchema).length(4),
}).superRefine((v, ctx) => {
  const right = v.options.filter((o) => o.kind === "CORRECT").length;
  if (right !== 1) ctx.addIssue({ code: "custom", message: `exactly one CORRECT option is required (got ${right})` });
  const texts = new Set(v.options.map((o) => o.text.toLowerCase()));
  if (texts.size !== 4) ctx.addIssue({ code: "custom", message: "the four option texts must differ" });
  const prompts = new Set([...v.options.map((o) => o.imagePrompt.toLowerCase()), v.scenePrompt.toLowerCase()]);
  if (prompts.size !== 5) ctx.addIssue({ code: "custom", message: "the scene prompt and the four image prompts must all differ" });
});
export const variantsSchema = z.object({ character: text(600), items: z.array(z.unknown()) });
export type VariantItem = z.infer<typeof itemSchema>;

/** Pulls a JSON object out of a model reply (models sometimes wrap it in ```json fences). */
export function extractJson(raw: string): unknown {
  const t = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(t); } catch { /* try the outermost braces */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("not JSON");
}

export interface Checked { character: string | null; good: Map<number, VariantItem>; problems: Map<number, string>; fatal?: string }
/** Checks one model reply against the sentences that were asked for. Good items are kept; the bad ones come back with the reason. */
export function checkVariants(raw: unknown, asked: number[]): Checked {
  const base = variantsSchema.safeParse(raw);
  const good = new Map<number, VariantItem>(), problems = new Map<number, string>();
  if (!base.success) return { character: null, good, problems, fatal: "reply must be {character, items[]}" };
  for (const it of base.data.items) {
    const p = itemSchema.safeParse(it);
    const idx = typeof (it as { index?: unknown })?.index === "number" ? (it as { index: number }).index : -1;
    if (!p.success) { if (asked.includes(idx)) problems.set(idx, p.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")); continue; }
    if (!asked.includes(p.data.index)) continue;
    good.set(p.data.index, p.data);
  }
  for (const i of asked) if (!good.has(i) && !problems.has(i)) problems.set(i, "missing from the reply");
  return { character: base.data.character, good, problems };
}

/** Image prompt: the one character of the whole story + this scene + a fixed style tail. */
export const IMAGE_STYLE = "flat cartoon illustration, bright colors, simple background, no text, no words, no letters";
export function buildImagePrompt(character: string, scene: string): string {
  return `${character.trim().replace(/[.\s]+$/, "")}. ${scene.trim().replace(/[.\s]+$/, "")}. ${IMAGE_STYLE}`.slice(0, 2000);
}

// ------------------------------------------------------------------ order of the pictures

function hash(s: string): number { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed: number) { let a = seed; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
/** Fisher-Yates with a seeded generator: the same seed (attempt + sentence) always gives the same order, so a reload does not reshuffle. */
export function shuffleOptions<T>(items: readonly T[], seed: string): T[] {
  const a = [...items], r = rng(hash(seed));
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

export const MAX_ITEMS = 20;
export const MAX_PDF_BYTES = 60 * 1024 * 1024;
