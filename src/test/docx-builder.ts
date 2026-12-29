import JSZip from "jszip";

/** A small .docx maker for tests: real OOXML (tables, bold runs, styles), so the importer is tried on the same kind of file Word writes. */
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** `**bold**` inside a text becomes a bold run. */
export function runs(text: string, opts: { allBold?: boolean; styleBold?: boolean } = {}): string {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) => {
    const b = part.startsWith("**");
    const t = esc(b ? part.slice(2, -2) : part);
    const pr = b || opts.allBold ? "<w:rPr><w:b/></w:rPr>" : opts.styleBold ? '<w:rPr><w:rStyle w:val="Strong"/></w:rPr>' : "";
    return `<w:r>${pr}<w:t xml:space="preserve">${t}</w:t></w:r>`;
  }).join("");
}
export const para = (text: string, o: { style?: string; allBold?: boolean; styleBold?: boolean } = {}) => `<w:p>${o.style ? `<w:pPr><w:pStyle w:val="${o.style}"/></w:pPr>` : ""}${runs(text, o)}</w:p>`;
/** A cell may have several lines ("\n"): each is a paragraph of its own, like the cells of the real book. */
export const row = (cells: string[]) => `<w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="2000" w:type="dxa"/></w:tcPr>${c.split("\n").map((l) => para(l)).join("")}</w:tc>`).join("")}</w:tr>`;
export const table = (rows: string[][]) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.map(row).join("")}</w:tbl>`;

export interface UnitSpec { heading?: string | null; words?: string[][]; header?: boolean; title?: string | null; paras?: string[]; headingInTable?: boolean }
export function unitXml(u: UnitSpec): string {
  let x = "";
  if (u.headingInTable && u.heading) x += table([[u.heading], ...(u.words ?? [])]);
  else {
    if (u.heading) x += para(u.heading, { style: "Heading1" });
    x += para("WORD LIST");
    if (u.words) x += table([...(u.header ? [["Word", "Pronunciation", "Part of speech", "Definition", "Example"]] : []), ...u.words]);
  }
  if (u.title) x += para(u.title, { style: "Title" });
  for (const p of u.paras ?? []) x += para(p);
  return x;
}

/** `files`: more parts of the package, e.g. { "word/media/image1.png": bytes } (they make a file big, like the pictures of a real book). */
export async function buildDocx(units: UnitSpec[], extraBody = "", files: Record<string, Buffer> = {}): Promise<Buffer> {
  const body = extraBody + units.map(unitXml).join("");
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/></w:rPr></w:style>
<w:style w:type="character" w:styleId="Strong"><w:name w:val="Strong"/><w:rPr><w:b/></w:rPr></w:style></w:styles>`;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file("word/document.xml", document);
  zip.file("word/styles.xml", styles);
  const media = Object.keys(files);
  if (media.length) {
    zip.file("word/_rels/document.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${media.map((n, i) => `<Relationship Id="rIdM${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${n.replace(/^word\//, "")}"/>`).join("")}</Relationships>`);
    for (const [n, b] of Object.entries(files)) zip.file(n, b);
  }
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/** A unit like the real books: 6 words with transcription and part of speech, a story where the new words are bold. */
export function sampleUnit(n: number, o: Partial<UnitSpec> = {}): UnitSpec {
  return {
    heading: `UNIT ${n}`, header: true,
    words: [
      ["arrive", "[ə-ráyv]", "v.", "to get to a place", "They will arrive at noon."],
      ["boat", "[bówt]", "n.", "a small ship", "We went out in a boat."],
      ["harbor", "[hár-bər]", "n.", "a place where ships stay", "The harbor was full."],
      ["castle", "[kás-əl]", "n.", "a large old building", "The castle is old."],
      ["quiet", "[kwáy-ət]", "adj.", "making little noise", "It was a quiet night."],
      ["quickly", "[kwík-lee]", "adv.", "in a fast way", "He ran quickly."],
    ],
    title: "A Day at the Harbor",
    paras: [
      "Tom **arrived** at the **harbor** early. His **boat** was small and old. Mr. Lee waved from the dock.",
      "A seagull sang a happy song. The **castle** was **quiet** and Tom walked **quickly** home.",
    ],
    ...o,
  };
}

// ---------------------------------------------------------------- the structure of the real book
const REAL_WORDS: [string, string, string, string, string][] = [
  ["arrive", "ə-ráyv", "v.", "to get to a place", "They will arrive at noon."], ["boat", "bówt", "n.", "a small ship", "We went out in a boat."],
  ["harbor", "hár-bər", "n.", "a place where ships stay", "The harbor was full."], ["castle", "kás-əl", "n.", "a large old building", "The castle is old."],
  ["quiet", "kwáy-ət", "adj.", "making little noise", "It was a quiet night."], ["quickly", "kwík-lee", "adv.", "in a fast way", "He ran quickly."],
  ["garden", "gár-dən", "n.", "a place with plants", "We sat in the garden."], ["bridge", "bríj", "n.", "a way over water", "The bridge is long."],
  ["forest", "fór-əst", "n.", "a large wood", "The forest is green."], ["island", "áy-lənd", "n.", "land in the sea", "The island is small."],
  ["window", "wín-dow", "n.", "glass in a wall", "Open the window."], ["river", "rív-ər", "n.", "water that flows", "The river is wide."],
  ["travel", "tráv-əl", "v.", "to go far", "I like to travel."], ["famous", "féy-məs", "adj.", "known by many", "A famous song."],
  ["early", "ə́r-lee", "adv.", "before the usual time", "We left early."], ["simple", "sím-pəl", "adj.", "easy to do", "A simple game."],
  ["market", "már-kət", "n.", "a place to buy food", "The market opens at six."], ["neighbor", "néy-bər", "n.", "a person next door", "My neighbor is kind."],
  ["journey", "jɚ́-nee", "n.", "a long trip", "A long journey."], ["message", "més-ij", "n.", "words you send", "I got a message."],
];
const realCell = (w: (typeof REAL_WORDS)[number]) => `**${w[0]}** [${w[1]}]\n${w[2]} ${w[3]}\n${w[4]}`;
export interface RealUnitOpts { cols?: 1 | 3; track?: boolean; storyParas?: string[]; title?: string | null; trackAfterStory?: boolean; headingCells?: string[] }

/**
 * A unit exactly as the real book has it: a 4-cell heading table "UNIT" | "1" | "" | "WORD LIST"; two word tables of 10 rows x 3 columns
 * (the entry "word [transcription] / part of speech and definition / example" stands in the first cell) with a small "Track" table between them;
 * then the story: a short title paragraph and plain paragraphs where the new words are bold.
 * cols = 3 puts three entries in every row instead (3 words per row).
 */
export function realUnitXml(n: number, o: RealUnitOpts = {}): string {
  const heading = table([o.headingCells ?? ["UNIT", String(n), "", "WORD LIST"]]);
  const entries = REAL_WORDS.map(realCell);
  const mk = (list: string[]) => table(o.cols === 3
    ? Array.from({ length: Math.ceil(list.length / 3) }, (_, r) => [list[r * 3] ?? "", list[r * 3 + 1] ?? "", list[r * 3 + 2] ?? ""])
    : list.map((e, i) => [e, `tarjima ${i + 1}`, ""]));
  const track = table([[`Track ${n}-1`]]);
  const title = o.title === null ? "" : para(o.title ?? "A Day at the Harbor");
  const story = (o.storyParas ?? [
    "Tom **arrived** at the **harbor** early. His **boat** was small and old. Mr. Lee waved from the dock.",
    "A seagull sang a happy song. The **castle** was **quiet** and Tom walked **quickly** home.",
  ]).map((x) => para(x)).join("");
  return heading + mk(entries.slice(0, 10)) + (o.track === false ? "" : track) + mk(entries.slice(10)) + title + story + (o.trackAfterStory ? track : "");
}
export const realBook = (units: number[], o: RealUnitOpts = {}) => buildDocx([], para("4000 Essential English Words") + units.map((n) => realUnitXml(n, o)).join(""));
