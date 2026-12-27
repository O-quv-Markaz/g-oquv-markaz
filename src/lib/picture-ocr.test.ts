import { describe, expect, it } from "vitest";
import { OCR_MAX_PAGES, checkOcrStory, checkOcrWords, checkRanges, formatRange, parsePageRange, selectOcrSentences } from "./picture-ocr";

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

const pages = (...kinds: string[]) => kinds.map((kind, i) => ({ page: i + 1, kind }));

describe("WORD LIST answer of Gemini", () => {
  const ok = { pages: pages("WORD_LIST", "WORD_LIST"), words: [
    { page: 1, word: "arrive", phonetic: "/əˈraɪv/", pos: "v." }, { page: 1, word: "boat", phonetic: "/boʊt/", pos: "n." }, { page: 2, word: "Harbor", phonetic: "", pos: "n." }] };
  it("accepts a good answer and keeps word, transcription and part of speech", () => {
    const c = checkOcrWords(ok, 2);
    expect(c.ok && c.value).toEqual([{ word: "arrive", phonetic: "/əˈraɪv/", pos: "v." }, { word: "boat", phonetic: "/boʊt/", pos: "n." }, { word: "Harbor", phonetic: "", pos: "n." }]);
  });
  it("words from a page that is not a WORD LIST page are dropped, the page is reported", () => {
    const mixed = { pages: pages("WORD_LIST", "STORY"), words: [...ok.words.slice(0, 2), { page: 2, word: "castle", phonetic: "", pos: "" }] };
    const c = checkOcrWords(mixed, 2);
    expect(c.ok && c.value.map((w) => w.word)).toEqual(["arrive", "boat"]); expect(c.ok && c.skipped).toEqual([2]);
  });
  it("no WORD LIST page at all is refused with the page numbers", () => {
    expect(checkOcrWords({ pages: pages("STORY", "EXERCISE"), words: [] }, 2)).toMatchObject({ ok: false, code: "wrongPages", pages: [1, 2] });
  });
  it("refuses broken JSON shapes: missing pages, wrong count, bad word, empty list", () => {
    expect(checkOcrWords("nope", 2)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrWords({ words: [] }, 2)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrWords({ pages: pages("WORD_LIST"), words: ok.words }, 2)).toMatchObject({ ok: false, code: "invalid" }); // one picture is missing
    expect(checkOcrWords({ pages: [{ page: 1, kind: "WORD_LIST" }, { page: 1, kind: "WORD_LIST" }], words: ok.words }, 2)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrWords({ pages: pages("WORD_LIST", "WORD_LIST"), words: [{ page: 1, word: "12 arrive", phonetic: "", pos: "" }] }, 2)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrWords({ pages: pages("WORD_LIST", "WORD_LIST"), words: [] }, 2)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrWords({ pages: [{ page: 1, kind: "MAP" }, { page: 2, kind: "WORD_LIST" }], words: [] }, 2)).toMatchObject({ ok: false });
  });
  it("a repeated word is kept once", () => {
    const c = checkOcrWords({ pages: pages("WORD_LIST"), words: [{ page: 1, word: "boat" }, { page: 1, word: "Boat" }] }, 1);
    expect(c.ok && c.value).toHaveLength(1);
  });
});

describe("story answer of Gemini", () => {
  const ok = { pages: pages("STORY"), sentences: [
    { page: 1, text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] },
    { page: 1, text: "His boat was small.", bold: ["boat", "castle"] }] };
  it("keeps the sentences in order; bold words are kept only if they stand in the sentence", () => {
    const c = checkOcrStory(ok, 1);
    expect(c.ok && c.value).toEqual([{ text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] }, { text: "His boat was small.", bold: ["boat"] }]);
  });
  it("a WORD LIST page inside the story part is not mixed in", () => {
    const c = checkOcrStory({ pages: pages("WORD_LIST", "STORY"), sentences: [{ page: 1, text: "1. arrive: to get somewhere", bold: [] }, { page: 2, text: "Tom arrived at the harbor early.", bold: [] }] }, 2);
    expect(c.ok && c.value.map((s) => s.text)).toEqual(["Tom arrived at the harbor early."]); expect(c.ok && c.skipped).toEqual([1]);
    expect(checkOcrStory({ pages: pages("WORD_LIST"), sentences: [] }, 1)).toMatchObject({ ok: false, code: "wrongPages", pages: [1] });
  });
  it("refuses broken shapes", () => {
    expect(checkOcrStory({ pages: pages("STORY") }, 1)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrStory({ pages: pages("STORY"), sentences: [{ page: 1, text: "Hi", bold: [] }] }, 1)).toMatchObject({ ok: false, code: "invalid" }); // too short to be a sentence
    expect(checkOcrStory({ pages: pages("STORY"), sentences: [] }, 1)).toMatchObject({ ok: false, code: "invalid" });
    expect(checkOcrStory({ pages: pages("STORY"), sentences: [{ page: 1, text: "A long enough sentence here.", bold: "x" }] }, 1)).toMatchObject({ ok: false, code: "invalid" });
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
