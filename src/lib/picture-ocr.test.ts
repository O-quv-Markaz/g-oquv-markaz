import { describe, expect, it } from "vitest";
import { OCR_MAX_PAGES, OCR_MIN_WORDS, checkOcrStoryPage, checkOcrWordsPage, checkRanges, formatRange, joinStoryPages, parsePageRange, selectOcrSentences } from "./picture-ocr";

describe("page ranges (scanned book)", () => {
  it("reads 8-9, a single page and an en dash", () => {
    expect(parsePageRange("8-9")).toEqual({ ok: true, from: 8, to: 9, count: 2 });
    expect(parsePageRange(" 12 ")).toEqual({ ok: true, from: 12, to: 12, count: 1 });
    expect(parsePageRange("10–15")).toMatchObject({ ok: true, count: 6 });
  });
  it("the limit is 10 pages: 10 is fine, 11 is refused", () => {
    expect(parsePageRange("1-10")).toMatchObject({ ok: true, count: 10 });
    expect(parsePageRange("1-11")).toEqual({ ok: false, code: "tooManyPages" });
    expect(OCR_MAX_PAGES).toBe(10);
  });
  it("refuses nonsense, a backwards range and a page outside the book", () => {
    for (const bad of ["", "abc", "0", "0-3", "9-8", "-3", "1-", "1,2", "1-2-3"]) expect(parsePageRange(bad), bad).toEqual({ ok: false, code: "badRange" });
    expect(parsePageRange("190-197", 196)).toEqual({ ok: false, code: "outOfBook" });
    expect(parsePageRange("190-196", 196)).toMatchObject({ ok: true });
  });
  it("both parts together are at most 10 pages and never overlap", () => {
    const r = (s: string) => { const x = parsePageRange(s); if (!x.ok) throw new Error(s); return x; };
    expect(checkRanges(r("8-9"), r("12"))).toEqual({ ok: true });
    expect(checkRanges(r("1-5"), r("6-10"))).toEqual({ ok: true });
    expect(checkRanges(r("1-6"), r("7-11"))).toEqual({ ok: false, code: "tooManyPages" });
    expect(checkRanges(r("8-9"), r("9-10"))).toEqual({ ok: false, code: "overlap" });
    expect(formatRange(r("8-9"))).toBe("8-9"); expect(formatRange(r("12"))).toBe("12");
  });
});

describe("one WORD LIST page answered by Gemini", () => {
  const ok = { kind: "WORD_LIST", words: [{ word: "arrive", phonetic: "/əˈraɪv/", pos: "v." }, { word: "boat", phonetic: "/boʊt/", pos: "n." }, { word: "Harbor", phonetic: "", pos: "n." }] };
  it("accepts a good answer and keeps word, transcription and part of speech", () => {
    const c = checkOcrWordsPage(ok);
    expect(c.ok && c.kind).toBe("WORD_LIST");
    expect(c.ok && c.value).toEqual([{ word: "arrive", phonetic: "/əˈraɪv/", pos: "v." }, { word: "boat", phonetic: "/boʊt/", pos: "n." }, { word: "Harbor", phonetic: "", pos: "n." }]);
  });
  it("the kind Gemini gives is only information: any kind is accepted and the words are kept", () => {
    for (const kind of ["EXERCISE", "STORY", "OTHER", "exercise", "word-list", "something else", undefined]) {
      const c = checkOcrWordsPage({ ...ok, kind });
      expect(c.ok, String(kind)).toBe(true);
      expect(c.ok && c.value).toHaveLength(3);
    }
    expect(checkOcrWordsPage({ ...ok, kind: "exercise" })).toMatchObject({ kind: "EXERCISE" });
    expect(checkOcrWordsPage({ ...ok, kind: "word-list" })).toMatchObject({ kind: "WORD_LIST" });
    expect(checkOcrWordsPage({ ...ok, kind: "something else" })).toMatchObject({ kind: "OTHER" });
  });
  it("an empty page is a valid answer (the caller counts the total)", () => {
    expect(checkOcrWordsPage({ kind: "OTHER", words: [] })).toEqual({ ok: true, kind: "OTHER", value: [] });
  });
  it("refuses broken shapes: not an object, no list, a word with digits", () => {
    expect(checkOcrWordsPage("nope")).toMatchObject({ ok: false });
    expect(checkOcrWordsPage({ kind: "WORD_LIST" })).toMatchObject({ ok: false });
    expect(checkOcrWordsPage({ words: [{ word: "12 arrive" }] })).toMatchObject({ ok: false });
    expect(checkOcrWordsPage({ words: [{ phonetic: "x" }] })).toMatchObject({ ok: false });
  });
  it("a repeated word is kept once", () => {
    const c = checkOcrWordsPage({ words: [{ word: "boat" }, { word: "Boat" }] });
    expect(c.ok && c.value).toHaveLength(1);
  });
  it("needs at least 5 words in all", () => { expect(OCR_MIN_WORDS).toBe(5); });
});

describe("one story page answered by Gemini", () => {
  const ok = { kind: "STORY", sentences: [
    { text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] },
    { text: "His boat was small.", bold: ["boat", "castle"] }] };
  it("keeps the sentences in order; bold words are kept only if they stand in the sentence", () => {
    const c = checkOcrStoryPage(ok);
    expect(c.ok && c.value).toEqual([{ text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] }, { text: "His boat was small.", bold: ["boat"] }]);
  });
  it("any kind is accepted; refuses broken shapes", () => {
    expect(checkOcrStoryPage({ ...ok, kind: "WORD_LIST" })).toMatchObject({ ok: true, kind: "WORD_LIST" });
    expect(checkOcrStoryPage({ kind: "STORY" })).toMatchObject({ ok: false });
    expect(checkOcrStoryPage({ sentences: [{ text: "Hi", bold: [] }] })).toMatchObject({ ok: false }); // too short to be a sentence
    expect(checkOcrStoryPage({ sentences: [{ text: "A long enough sentence here.", bold: "x" }] })).toMatchObject({ ok: false });
    expect(checkOcrStoryPage({ sentences: [] })).toEqual({ ok: true, kind: "OTHER", value: [] });
  });
  it("a sentence that runs over to the next page is joined", () => {
    const j = joinStoryPages([[{ text: "Tom walked to the harbor and saw", bold: ["harbor"] }], [{ text: "a small boat on the water.", bold: ["boat"] }, { text: "He smiled.", bold: [] }]]);
    expect(j).toEqual([{ text: "Tom walked to the harbor and saw a small boat on the water.", bold: ["harbor", "boat"] }, { text: "He smiled.", bold: [] }]);
    expect(joinStoryPages([[{ text: "He smiled.", bold: [] }], [{ text: "The next one starts here.", bold: [] }]])).toHaveLength(2); // a finished sentence is never joined
  });
});

describe("two sources compared when the sentences are chosen", () => {
  const words = [{ word: "arrive" }, { word: "boat" }, { word: "harbor" }, { word: "castle" }];
  const story = [
    { text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] },
    { text: "His boat was small and old.", bold: [] }, // in the list, not marked in the story
    { text: "The old castle stood on the hill.", bold: ["castle"] }, // marked and in the list
    { text: "A seagull sang a song.", bold: ["seagull"] }, // marked but NOT in the list
    { text: "It was a quiet day.", bold: [] },
  ];
  it("takes the sentences that hold a WORD LIST word and lists every difference", () => {
    const s = selectOcrSentences(story, words);
    expect(s.sentences.map((x) => x.text)).toEqual(["Tom arrived at the harbor early.", "His boat was small and old.", "The old castle stood on the hill."]);
    expect(s.totalSentences).toBe(5); expect(s.missingWords).toEqual([]);
    expect(s.markedNotInList).toEqual(["seagull"]);
    expect(s.listNotMarked).toEqual(["boat"]);
  });
  it("a WORD LIST word that is nowhere in the story is reported as missing", () => {
    expect(selectOcrSentences(story.slice(0, 2), words).missingWords).toEqual(["castle"]);
  });
  it("boat is not boathouse here either", () => {
    expect(selectOcrSentences([{ text: "They walked to the boathouse by the lake.", bold: [] }], words).sentences).toHaveLength(0);
  });
});
