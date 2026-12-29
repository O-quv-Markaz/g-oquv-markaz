import { describe, expect, it } from "vitest";
import { buildDocx, para, realBook, realUnitXml, sampleUnit, table } from "../test/docx-builder";
import { parseDocx, parseWordCells, parseWordRow, selectDocxSentences } from "./picture-docx";

async function read(units: Parameters<typeof buildDocx>[0], extra = "") {
  const r = await parseDocx(await buildDocx(units, extra));
  if (!r.ok) throw new Error(r.code);
  return r.value;
}

describe("DOCX: units", () => {
  it("cuts a book into units by the UNIT heading; text before the first unit is ignored; the units come in order", async () => {
    const d = await read([sampleUnit(1), sampleUnit(2), sampleUnit(3)], para("4000 Essential English Words") + para("Book 1"));
    expect(d.units.map((u) => u.unit)).toEqual([1, 2, 3]);
    expect(d.ignoredBlocks).toBe(2); expect(d.missingUnits).toEqual([]);
    expect(d.units[0]!.heading).toBe("UNIT 1");
  });
  it("30 units at once", async () => {
    const d = await read(Array.from({ length: 30 }, (_, i) => sampleUnit(i + 1)));
    expect(d.units).toHaveLength(30); expect(d.units.every((u) => u.words.length === 6 && u.sentences.length > 0 && u.issues.length === 0)).toBe(true);
  });
  it("a heading written as 'Unit 7 - Travel', and a heading that is the first row of the table", async () => {
    const d = await read([sampleUnit(7, { heading: "Unit 7 - Travel" }), sampleUnit(8, { heading: "UNIT 8", headingInTable: true })]);
    expect(d.units.map((u) => u.unit)).toEqual([7, 8]);
    expect(d.units[1]!.words).toHaveLength(6); expect(d.units[1]!.sentences.length).toBeGreaterThan(0);
  });
  it("a missing unit and a repeated unit are shown; the first one wins for the numbering gap", async () => {
    const d = await read([sampleUnit(1), sampleUnit(2), sampleUnit(5), sampleUnit(5)]);
    expect(d.missingUnits).toEqual([3, 4]);
    expect(d.units[3]!.issues.map((i) => i.code)).toContain("duplicate");
  });
  it("a story sentence that begins with the word Unit is not a heading", async () => {
    const d = await read([sampleUnit(1, { paras: ["Unit leaders met at noon. The **boat** was ready."] })]);
    expect(d.units).toHaveLength(1);
    expect(d.units[0]!.sentences.map((s) => s.text)).toContain("Unit leaders met at noon.");
  });
  it("a file that is not a docx, a zip without a document and a book without units are refused", async () => {
    expect(await parseDocx(Buffer.from("hello world"))).toEqual({ ok: false, code: "notDocx" });
    expect(await parseDocx(Buffer.from("PK\u0003\u0004 not really a zip"))).toEqual({ ok: false, code: "notDocx" });
    const JSZip = (await import("jszip")).default; const z = new JSZip(); z.file("a.txt", "x");
    expect(await parseDocx(await z.generateAsync({ type: "nodebuffer" }))).toEqual({ ok: false, code: "notDocx" });
    expect(await parseDocx(await buildDocx([], para("Just text") + para("no units here")))).toEqual({ ok: false, code: "noUnits", seen: ["¶ Just text", "¶ no units here"] });
  });
});

describe("DOCX: WORD LIST table", () => {
  it("takes word, [transcription] and part of speech from the cells; definition and example are not taken", async () => {
    const u = (await read([sampleUnit(1)])).units[0]!;
    expect(u.words.map((w) => w.word)).toEqual(["arrive", "boat", "harbor", "castle", "quiet", "quickly"]);
    expect(u.words[0]).toEqual({ word: "arrive", phonetic: "[ə-ráyv]", pos: "v." });
    expect(u.words[4]).toEqual({ word: "quiet", phonetic: "[kwáy-ət]", pos: "adj." });
    expect(JSON.stringify(u.words)).not.toMatch(/get to a place|They will/);
    expect(u.issues).toEqual([]); // the header row is not a problem
  });
  it("other cell layouts: all in one cell, numbered, part of speech spelled out, in front of the transcription", () => {
    expect(parseWordRow(["1. arrive [ə-ráyv] v. to get there", "They arrive."])).toEqual({ word: { word: "arrive", phonetic: "[ə-ráyv]", pos: "v." }, noPos: false });
    expect(parseWordRow(["boat", "[bówt]", "noun", "a ship"]).word).toMatchObject({ word: "boat", pos: "n." });
    expect(parseWordRow(["record", "[rék-ərd]", "n./v.", "a note"]).word?.pos).toBe("n./v.");
    expect(parseWordRow(["look after", "[lúk áf-tər]", "phr. v.", "take care"]).word?.word).toBe("look after");
    expect(parseWordRow(["quiet", "adj.", "[kwáy-ət]", "still"]).word?.pos).toBe("adj.");
    expect(parseWordRow(["quiet", "[kwáy-ət]", "still"])).toMatchObject({ word: { pos: "" }, noPos: true });
  });
  it("rows without a transcription are not words (header, notes, empty); a repeated word is taken once", async () => {
    expect(parseWordRow(["Word", "Pronunciation", "Part of speech"])).toEqual({});
    expect(parseWordRow(["", "", ""])).toEqual({});
    expect(parseWordRow(["Note: see page 4", "[x]"]).word).toBeUndefined(); // "Note: see page 4" is not a word
    const d = await read([sampleUnit(1, { words: [["arrive", "[ə-ráyv]", "v.", "x", "y"], ["boat", "[bówt]", "n.", "x", "y"], ["Arrive", "[ə-ráyv]", "v.", "again", "z"], ["see page 4", "", "", "", ""]] })]);
    expect(d.units[0]!.words.map((w) => w.word)).toEqual(["arrive", "boat"]);
    const codes = d.units[0]!.issues.map((i) => i.code);
    expect(codes).toContain("fewWords"); expect(codes).toContain("rowsSkipped");
  });
  it("a unit without a table or with a thin one is reported with its unit number", async () => {
    const d = await read([sampleUnit(1), sampleUnit(2, { words: undefined }), sampleUnit(3, { words: [["boat", "[bówt]", "n.", "x", "y"]] })]);
    expect(d.units[1]!.issues).toEqual([{ code: "noWords" }]);
    expect(d.units[2]!.issues).toEqual([{ code: "fewWords", n: 1 }]);
  });
  it("two tables of one unit are one list", async () => {
    const body = para("UNIT 1", { style: "Heading1" }) + table([["arrive", "[ə-ráyv]", "v.", "a", "b"]]) + table([["boat", "[bówt]", "n.", "a", "b"]]) + para("The Title", { style: "Title" }) + para("Tom **arrived** by **boat**.");
    const u = (await read([], body)).units[0]!;
    expect(u.words.map((w) => w.word)).toEqual(["arrive", "boat"]);
    expect(u.title).toBe("The Title");
  });
});

describe("DOCX: story, title and bold words", () => {
  it("the title is kept apart and is not a sentence; paragraphs are cut into sentences", async () => {
    const u = (await read([sampleUnit(1)])).units[0]!;
    expect(u.title).toBe("A Day at the Harbor");
    expect(u.sentences.map((s) => s.text)).toEqual([
      "Tom arrived at the harbor early.", "His boat was small and old.", "Mr. Lee waved from the dock.",
      "A seagull sang a happy song.", "The castle was quiet and Tom walked quickly home.",
    ]);
    expect(u.paragraphs).toHaveLength(2);
    expect(u.sentences.some((s) => s.text.includes("A Day at the Harbor"))).toBe(false);
  });
  it("a title without the Title style is found as a short first paragraph without a full stop", async () => {
    const u = (await read([sampleUnit(1, { title: null, paras: ["The Lost Key", "A boy found a **boat** in the garden. He took it home."] })])).units[0]!;
    expect(u.title).toBe("The Lost Key");
    expect((await read([sampleUnit(1, { title: null, paras: ["Tom came to the **harbor** today.", "He sat there."] })])).units[0]!.title).toBe("");
  });
  it("bold words are kept with their sentence (bold from the run, from a character style, and a phrase made of two words)", async () => {
    const u = (await read([sampleUnit(1, { paras: ["Tom **arrived** at the **harbor** early. She will **look after** the boat. The **castle** was old."] })])).units[0]!;
    expect(u.sentences.map((s) => s.bold)).toEqual([["arrived", "harbor"], ["look after"], ["castle"]]);
  });
  it("bold from a character style (Strong) counts; <w:b w:val=0/> does not; bold by paragraph style counts", async () => {
    const body = para("UNIT 1", { style: "Heading1" }) + table([["arrive", "[ə-ráyv]", "v.", "a", "b"]]) + para("The Title", { style: "Title" }) +
      `<w:p><w:r><w:rPr><w:rStyle w:val="Strong"/></w:rPr><w:t>Tom</w:t></w:r><w:r><w:t xml:space="preserve"> will </w:t></w:r><w:r><w:rPr><w:b w:val="0"/></w:rPr><w:t>arrive</w:t></w:r><w:r><w:t xml:space="preserve"> at noon. Mia sat down.</w:t></w:r></w:p>`;
    const u = (await read([], body)).units[0]!;
    expect(u.sentences[0]).toEqual({ text: "Tom will arrive at noon.", bold: ["Tom"] });
  });
  it("a story with no bold at all is reported; a story written entirely in bold ignores the marks", async () => {
    const none = (await read([sampleUnit(1, { paras: ["Tom arrived at the harbor early. His boat was small."] })])).units[0]!;
    expect(none.issues.map((i) => i.code)).toContain("noBold"); expect(none.sentences.every((s) => s.bold.length === 0)).toBe(true);
    const body = para("UNIT 1", { style: "Heading1" }) + table([["arrive", "[ə-ráyv]", "v.", "a", "b"]]) + para("The Title", { style: "Title" }) + para("Tom arrived at the harbor early. His boat was small.", { allBold: true });
    const all = (await read([], body)).units[0]!;
    expect(all.issues.map((i) => i.code)).toContain("allBold"); expect(all.sentences.every((s) => s.bold.length === 0)).toBe(true);
  });
  it("a unit with no story is reported", async () => {
    const d = await read([sampleUnit(1, { title: null, paras: [] })]);
    expect(d.units[0]!.issues.map((i) => i.code)).toContain("noStory");
  });
  it("hidden text, deleted text and XML entities are handled", async () => {
    const body = para("UNIT 1", { style: "Heading1" }) + table([["arrive", "[ə-ráyv]", "v.", "a", "b"]]) + para("The Title", { style: "Title" }) +
      `<w:p><w:r><w:t>Tom &amp; Mia arrived early.</w:t></w:r><w:r><w:rPr><w:vanish/></w:rPr><w:t> HIDDEN </w:t></w:r><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del><w:r><w:t xml:space="preserve"> They sat down.</w:t></w:r></w:p>`;
    const u = (await read([], body)).units[0]!;
    expect(u.sentences.map((s) => s.text)).toEqual(["Tom & Mia arrived early.", "They sat down."]);
  });
});

describe("DOCX: choosing the sentences (WORD LIST and the bold words)", () => {
  const list = [{ word: "arrive" }, { word: "boat" }, { word: "harbor" }, { word: "castle" }, { word: "quiet" }, { word: "quickly" }];
  it("takes the sentences with a bold word that is in the list; the other sentences are left", async () => {
    const u = (await read([sampleUnit(1)])).units[0]!;
    const sel = selectDocxSentences(u.sentences, u.words);
    expect(sel.sentences.map((s) => s.text)).toEqual(["Tom arrived at the harbor early.", "His boat was small and old.", "The castle was quiet and Tom walked quickly home."]);
    expect(sel.sentences[0]!.words).toEqual(["arrive", "harbor"]);
    expect(sel.missingWords).toEqual([]); expect(sel.markedNotInList).toEqual([]); expect(sel.listNotMarked).toEqual([]); expect(sel.boldMissing).toBe(false);
  });
  it("the difference between the two sources is returned: bold words not in the list, list words in the story but never bold, list words not in the story", () => {
    const sentences = [
      { text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] },
      { text: "A seagull sang a happy song.", bold: ["seagull"] },
      { text: "The boat was quiet and very old.", bold: ["quiet"] }, // boat is in the list and in the text, but not bold
    ];
    const sel = selectDocxSentences(sentences, list);
    expect(sel.markedNotInList).toEqual(["seagull"]);
    expect(sel.listNotMarked).toEqual(["boat"]);
    expect(sel.missingWords).toEqual(["boat", "castle", "quickly"]);
    expect(sel.sentences.map((s) => s.words)).toEqual([["arrive", "harbor"], ["quiet"]]);
    expect(sel.sentences[1]!.marks.map((m) => m.word)).toEqual(["quiet"]); // only the bold word is marked
  });
  it("a story without any bold falls back to the WORD LIST alone, and says so", () => {
    const sel = selectDocxSentences([{ text: "Tom arrived at the harbor early.", bold: [] }, { text: "It was a nice day.", bold: [] }], list);
    expect(sel.boldMissing).toBe(true); expect(sel.sentences).toHaveLength(1); expect(sel.listNotMarked).toEqual([]);
  });
  it("a bold word matches its other forms (arrived -> arrive); very short sentences are not taken", () => {
    const sel = selectDocxSentences([{ text: "Tom arrived.", bold: ["arrived"] }, { text: "Tom arrived at noon.", bold: ["arrived"] }], list);
    expect(sel.sentences.map((s) => s.text)).toEqual(["Tom arrived at noon."]);
  });
});

describe("DOCX: the real book layout (4-cell heading table, word tables with the whole entry in one cell, Track tables)", () => {
  it("the heading table 'UNIT | 1 | | WORD LIST' is read as 'UNIT 1 WORD LIST' and starts a unit", async () => {
    const r = await parseDocx(await realBook([1, 2, 3]));
    if (!r.ok) throw new Error(r.code);
    expect(r.value.units.map((u) => u.unit)).toEqual([1, 2, 3]);
    expect(r.value.units[0]!.heading).toBe("UNIT 1 WORD LIST");
    expect(r.value.ignoredBlocks).toBe(1); // only the book name before the first unit
  });
  it("each unit has its 20 words from the two word tables (word, [transcription], part of speech); definition and example are not taken", async () => {
    const r = await parseDocx(await realBook([1]));
    if (!r.ok) throw new Error(r.code);
    const u = r.value.units[0]!;
    expect(u.words).toHaveLength(20);
    expect(u.words[0]).toEqual({ word: "arrive", phonetic: "[ə-ráyv]", pos: "v." });
    expect(u.words[4]).toEqual({ word: "quiet", phonetic: "[kwáy-ət]", pos: "adj." });
    expect(u.words[10]).toEqual({ word: "window", phonetic: "[wín-dow]", pos: "n." }); // the first word of the table after the Track table
    expect(JSON.stringify(u.words)).not.toMatch(/to get to a place|They will|tarjima/);
    expect(u.issues).toEqual([]);
  });
  it("the small table with 'Track 1-1' is skipped: no problem is reported for it and the words around it stay in one list", async () => {
    const r = await parseDocx(await realBook([1]));
    if (!r.ok) throw new Error(r.code);
    expect(r.value.units[0]!.issues.map((i) => i.code)).not.toContain("rowsSkipped");
    expect(r.value.units[0]!.words.map((w) => w.word)).toEqual(expect.arrayContaining(["harbor", "neighbor"])); // before and after the Track table
    const same = await parseDocx(await realBook([1], { track: false }));
    expect(same.ok && same.value.units[0]!.words).toEqual(r.value.units[0]!.words);
  });
  it("a Track table after the story does not cut the story away", async () => {
    const r = await parseDocx(await realBook([1], { trackAfterStory: true }));
    if (!r.ok) throw new Error(r.code);
    expect(r.value.units[0]!.sentences.length).toBe(5);
  });
  it("the story: the first short paragraph is the title, the others are sentences with their bold words", async () => {
    const r = await parseDocx(await realBook([1]));
    if (!r.ok) throw new Error(r.code);
    const u = r.value.units[0]!;
    expect(u.title).toBe("A Day at the Harbor");
    expect(u.sentences.map((s) => s.bold)).toEqual([["arrived", "harbor"], ["boat"], [], [], ["castle", "quiet", "quickly"]]);
  });
  it("three entries in a row (3 columns of words) give three words per row", async () => {
    const r = await parseDocx(await realBook([1], { cols: 3 }));
    if (!r.ok) throw new Error(r.code);
    expect(r.value.units[0]!.words.map((w) => w.word).sort()).toEqual(["arrive", "boat", "bridge", "castle", "early", "famous", "forest", "garden", "harbor", "island", "journey", "market", "message", "neighbor", "quickly", "quiet", "river", "simple", "travel", "window"]);
    expect(parseWordCells(["a [x] n. one", "b [y] v. two", "c [z] adj. three"]).map((x) => x.word?.word)).toEqual(["a", "b", "c"]);
  });
  it("other ways to write the heading row: 'UNIT 1' in one cell, 'UNIT | 1', 'Unit 5 - Travel'; a word row is never a heading", async () => {
    for (const cells of [["UNIT 1"], ["UNIT", "1"], ["Unit", "1", "", "", "WORD LIST"], ["UNIT 1 - Travel", "WORD LIST"]]) {
      const r = await parseDocx(await buildDocx([], realUnitXml(1, { headingCells: cells })));
      expect(r.ok && r.value.units.map((u) => u.unit)).toEqual([1]);
    }
    const r = await parseDocx(await buildDocx([], table([["unit [yóo-nit] n. one part of a book", "x", ""]]) + table([["UNIT", "2", "", "WORD LIST"]]) + table([["boat [bówt] n. a ship", "", ""]])));
    expect(r.ok && r.value.units.map((u) => u.unit)).toEqual([2]);
    expect(r.ok && r.value.units[0]!.words.map((w) => w.word)).toEqual(["boat"]);
  });
  it("when no unit is found, the first 10 short texts of the file are returned, so the admin can see where the file differs", async () => {
    const xml = para("Book One") + table([["Lesson", "1", "", "WORD LIST"]]) + Array.from({ length: 12 }, (_, i) => para(`Heading number ${i + 1}`)).join("");
    const r = await parseDocx(await buildDocx([], xml));
    expect(r.ok).toBe(false);
    if (r.ok || r.code !== "noUnits") throw new Error("expected noUnits");
    expect(r.seen).toHaveLength(10);
    expect(r.seen![0]).toBe("¶ Book One"); expect(r.seen![1]).toBe("▦ Lesson | 1 | | WORD LIST"); expect(r.seen![2]).toBe("¶ Heading number 1");
  });
});
