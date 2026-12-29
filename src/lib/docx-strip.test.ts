import crypto from "node:crypto";
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildDocx, sampleUnit } from "../test/docx-builder";
import { DOCX_PICK_MAX_BYTES, DOCX_SEND_MAX_BYTES, StripError, formatSize, stripDocx } from "./docx-strip";
import { parseDocx } from "./picture-docx";

// pictures do not compress: random bytes make a file as big as a real book with pictures
const big = (mb: number) => crypto.randomBytes(Math.round(mb * 1024 * 1024));
const withPictures = (units = [sampleUnit(1), sampleUnit(2)]) => buildDocx(units, "", {
  "word/media/image1.png": big(3), "word/media/image2.jpeg": big(2), "word/embeddings/oleObject1.bin": big(1), "word/fonts/font1.odttf": big(1),
});

describe("DOCX cleaning in the browser", () => {
  it("takes out media, embeddings and fonts; the file gets much smaller", async () => {
    const src = await withPictures();
    expect(src.length).toBeGreaterThan(7 * 1024 * 1024);
    const r = await stripDocx(src);
    expect(r.before).toBe(src.length); expect(r.after).toBe(r.bytes.length); expect(r.after).toBeLessThan(20 * 1024); expect(r.removed).toBe(4);
    const names = Object.keys((await JSZip.loadAsync(r.bytes)).files);
    expect(names.filter((n) => /^word\/(media|embeddings|fonts)\//.test(n))).toEqual([]);
    expect(names).toEqual(expect.arrayContaining(["word/document.xml", "word/styles.xml", "[Content_Types].xml", "_rels/.rels"]));
  });

  it("the text, the tables and the bold words do not change: word/document.xml is the same, and the import gives the same units", async () => {
    const src = await withPictures([sampleUnit(1), sampleUnit(2, { paras: ["Tom **arrived** at the **boat** early. A **seagull** sang a song."] })]);
    const r = await stripDocx(src);
    const a = await JSZip.loadAsync(src), b = await JSZip.loadAsync(r.bytes);
    expect(await b.file("word/document.xml")!.async("string")).toBe(await a.file("word/document.xml")!.async("string"));
    expect(await b.file("word/styles.xml")!.async("string")).toBe(await a.file("word/styles.xml")!.async("string"));
    const before = await parseDocx(src), after = await parseDocx(Buffer.from(r.bytes));
    expect(before.ok && after.ok).toBe(true);
    expect(after).toEqual(before);
    if (after.ok) {
      expect(after.value.units[1]!.sentences[0]).toEqual({ text: "Tom arrived at the boat early.", bold: ["arrived", "boat"] });
      expect(after.value.units[0]!.words).toHaveLength(6); expect(after.value.units[0]!.title).toBe("A Day at the Harbor");
    }
  });

  it("the links to the removed files are dropped too (nothing dangles); the other links stay", async () => {
    const r = await stripDocx(await withPictures());
    const rels = await (await JSZip.loadAsync(r.bytes)).file("word/_rels/document.xml.rels")!.async("string");
    expect(rels).not.toMatch(/media\/|embeddings\/|fonts\//); expect(rels).toContain('Target="styles.xml"');
  });

  it("a docx without pictures stays as it is in content, and still works", async () => {
    const src = await buildDocx([sampleUnit(1)]);
    const r = await stripDocx(src);
    expect(r.removed).toBe(0);
    expect(await parseDocx(Buffer.from(r.bytes))).toEqual(await parseDocx(src));
  });

  it("the cleaning does not unpack the pictures (a 60 MB picture is skipped)", async () => {
    const t = Date.now();
    const r = await stripDocx(await buildDocx([sampleUnit(1)], "", { "word/media/huge.bin": big(40) }));
    expect(r.after).toBeLessThan(20 * 1024); expect(Date.now() - t).toBeLessThan(15000);
  });

  it("clear errors: not a docx, a zip without a document, still too big after cleaning, original too big to pick", async () => {
    const code = async (p: Promise<unknown>) => p.then(() => "ok", (e) => (e instanceof StripError ? e.code : "other"));
    expect(await code(stripDocx(Buffer.from("hello, I am not a zip file")))).toBe("notDocx");
    const z = new JSZip(); z.file("a.txt", "x");
    expect(await code(stripDocx(await z.generateAsync({ type: "uint8array" })))).toBe("notDocx");
    // a text so large that even the cleaned file is over the limit (limit lowered for the test, the same code path as the 10 MB limit)
    expect(await code(stripDocx(await withPictures(), { sendMax: 1024 }))).toBe("stillTooLarge");
    expect(await code(stripDocx(await buildDocx([sampleUnit(1)]), { pickMax: 100 }))).toBe("tooBigPick");
  });

  it("the limits are 150 MB to pick and 10 MB to send", () => {
    expect(DOCX_PICK_MAX_BYTES).toBe(150 * 1024 * 1024); expect(DOCX_SEND_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it("sizes are written like 62 MB and 340 KB", () => {
    expect(formatSize(62 * 1024 * 1024)).toBe("62 MB"); expect(formatSize(340 * 1024)).toBe("340 KB"); expect(formatSize(1.5 * 1024 * 1024)).toBe("1.5 MB"); expect(formatSize(500)).toBe("500 B");
  });
});
