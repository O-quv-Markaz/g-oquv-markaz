import { describe, expect, it } from "vitest";
import { buildImagePrompt, checkVariants, extractJson, findWords, inflect, looksScanned, matcherFor, parseBook, parseWordList, selectSentences, shuffleOptions, splitSentences } from "./picture-core";

const W = (...w: string[]) => w.map((word) => ({ word }));
const found = (sentence: string, ...words: string[]) => findWords(sentence, words.map(matcherFor)).map((m) => `${m.word}:${sentence.slice(m.start, m.end)}`);

describe("word forms (arrive / arrived, boat / boats)", () => {
  it("finds the base and its inflections", () => {
    expect(found("They arrived at noon.", "arrive")).toEqual(["arrive:arrived"]);
    expect(found("She arrives and he is arriving.", "arrive")).toEqual(["arrive:arrives", "arrive:arriving"]);
    expect(found("Two boats and one boat.", "boat")).toEqual(["boat:boats", "boat:boat"]);
    expect(found("The boat's captain waved.", "boat")).toEqual(["boat:boat's"]);
    expect(found("He stopped and she carried it, then studied.", "stop", "carry", "study")).toEqual(["stop:stopped", "carry:carried", "study:studied"]);
    expect(found("The children went home.", "child", "go")).toEqual(["child:children", "go:went"]);
  });
  it("never matches letters inside another word (boat is not in boathouse)", () => {
    expect(found("The boathouse was old.", "boat")).toEqual([]);
    expect(found("A boat-house, a lifeboat and a boathouse-keeper.", "boat")).toEqual([]);
    expect(found("He is bored; the board is wet.", "boat", "bore")).toEqual(["bore:bored"]);
    expect(found("Arrival is not arrive.", "arrive")).toEqual(["arrive:arrive"]);
  });
  it("matches case-insensitively, marks every new word of a sentence and handles two-word headwords", () => {
    expect(found("Boats arrived early.", "boat", "arrive")).toEqual(["boat:Boats", "arrive:arrived"]);
    expect(found("We ate ice creams.", "ice cream")).toEqual(["ice cream:ice creams"]);
    expect(found("He looked after the boat.", "look after")).toEqual(["look after:looked after"]);
  });
  it("inflect() makes the usual spellings", () => {
    const f = inflect("arrive");
    for (const x of ["arrive", "arrives", "arrived", "arriving"]) expect(f.has(x)).toBe(true);
    expect(inflect("boat").has("boathouse")).toBe(false);
  });
});

describe("sentences", () => {
  it("splits at full stops but not after Mr. / Dr. or an initial; joins hard-wrapped lines", () => {
    const s = splitSentences("Mr. Brown arrived by boat. He was\ntired! Was it late? Yes.\n\nDr. J. Smith waved.").map((x) => x.text);
    expect(s).toEqual(["Mr. Brown arrived by boat.", "He was tired!", "Was it late?", "Yes.", "Dr. J. Smith waved."]);
  });
  it("keeps only sentences with a new word and reports the report numbers", () => {
    const sel = selectSentences("The ship was big. Tom arrived by boat. Two boats came. It rained. The boathouse leaked.", W("arrive", "boat", "castle"));
    expect(sel.sentences.map((s) => s.text)).toEqual(["Tom arrived by boat.", "Two boats came."]);
    expect(sel.sentences[0]!.words).toEqual(["arrive", "boat"]); // both are marked in one sentence
    expect(sel.sentences[0]!.marks.map((m) => [m.word, "Tom arrived by boat.".slice(m.start, m.end)])).toEqual([["arrive", "arrived"], ["boat", "boat"]]);
    expect(sel.wordCount).toBe(3);
    expect(sel.missingWords).toEqual(["castle"]);
    expect(sel.totalSentences).toBe(5);
  });
});

describe("word list and book", () => {
  const LIST = "WORD LIST\n1. arrive [əˈraɪv] v. to get to a place\n2. boat /bəʊt/ n. a small ship\n3. ice cream n. a cold sweet food\n4. quick (adj.) fast\n";
  it("reads the word, the transcription and the part of speech", () => {
    expect(parseWordList(LIST)).toEqual([
      { word: "arrive", phonetic: "əˈraɪv", pos: "verb" },
      { word: "boat", phonetic: "bəʊt", pos: "noun" },
      { word: "ice cream", phonetic: "", pos: "noun" },
      { word: "quick", phonetic: "", pos: "adj" },
    ]);
  });
  it("splits pages into units: ignores the cover and the contents, joins repeated headers, separates list and story", () => {
    const pages = [
      "4000 Essential English Words\nBook 1",
      "Contents\nUnit 1 ..... 3\nUnit 2 ..... 9\nUnit 3 ..... 15",
      `Unit 1\n${LIST}`,
      "Unit 1\nTom arrived by boat.\nIt was a nice day.\n7",
      `Unit 2\nWORD LIST\n1. castle [ˈkɑːsl] n. a big old house\n2. king /kɪŋ/ n. a ruler\n3. run v. to go fast\n`,
      "Unit 2\nThe king ran to the castle.",
    ];
    const b = parseBook(pages);
    expect(b.units.map((u) => u.unit)).toEqual([1, 2]);
    expect(b.units[0]!.words.map((w) => w.word)).toEqual(["arrive", "boat", "ice cream", "quick"]);
    expect(b.units[0]!.storyText).toBe("Tom arrived by boat.\nIt was a nice day.");
    expect(b.units[0]!.wordListText).toContain("WORD LIST");
    expect(b.units[1]!.words).toHaveLength(3);
    expect(b.units[1]!.storyText).toBe("The king ran to the castle.");
  });
  it("tells a scanned book (no text layer) from a normal one", () => {
    expect(looksScanned(["", "  ", ""])).toBe(true);
    expect(looksScanned([])).toBe(true);
    expect(looksScanned(["x".repeat(900), "y".repeat(900)])).toBe(false);
  });
});

describe("what the language model returns", () => {
  const opt = (kind: string, n: number) => ({ kind, text: `text ${n}`, imagePrompt: `a picture ${n}`, note: "different" });
  const item = (index: number) => ({ index, question: "Which picture matches?", scenePrompt: `a big scene ${index}`, options: [opt("CORRECT", 1), opt("PLACE", 2), opt("TIME", 3), opt("ACTION", 4)] });
  it("accepts a valid reply", () => {
    const c = checkVariants({ character: "A boy with a red cap", items: [item(0), item(1)] }, [0, 1]);
    expect(c.character).toBe("A boy with a red cap"); expect([...c.good.keys()]).toEqual([0, 1]); expect(c.problems.size).toBe(0);
  });
  it("rejects what is broken and says which sentence", () => {
    const noRight = { ...item(1), options: [opt("PLACE", 1), opt("PLACE", 2), opt("TIME", 3), opt("ACTION", 4)] };
    const three = { ...item(2), options: [opt("CORRECT", 1), opt("PLACE", 2), opt("TIME", 3)] };
    const dup = { ...item(3), options: [opt("CORRECT", 1), opt("PLACE", 1), opt("TIME", 3), opt("ACTION", 4)] };
    const c = checkVariants({ character: "A girl", items: [item(0), noRight, three, dup] }, [0, 1, 2, 3, 4]);
    expect([...c.good.keys()]).toEqual([0]);
    expect([...c.problems.keys()].sort()).toEqual([1, 2, 3, 4]);
    expect(c.problems.get(4)).toMatch(/missing/);
    expect(checkVariants({ items: [] }, [0]).fatal).toBeTruthy();
    expect(checkVariants("nope", [0]).fatal).toBeTruthy();
  });
  it("every sentence needs its own scene picture, different from the four variants", () => {
    const noScene = { ...item(1), scenePrompt: undefined };
    const sameAsVariant = { ...item(2), scenePrompt: "A picture 2" }; // same as the second variant's prompt, ignoring case
    const c = checkVariants({ character: "A girl", items: [item(0), noScene, sameAsVariant] }, [0, 1, 2]);
    expect([...c.good.keys()]).toEqual([0]);
    expect(c.problems.get(1)).toMatch(/scenePrompt/); expect(c.problems.get(2)).toMatch(/differ/);
  });
  it("accepts JSON wrapped in code fences and refuses text", () => {
    expect(extractJson('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('Here you go: {"a":1} enjoy')).toEqual({ a: 1 });
    expect(() => extractJson("sorry, I cannot")).toThrow();
  });
  it("builds the image prompt: character + scene + the fixed style", () => {
    expect(buildImagePrompt("A boy with a red cap.", "He arrives at the port")).toBe("A boy with a red cap. He arrives at the port. flat cartoon illustration, bright colors, simple background, no text, no words, no letters");
  });
});

describe("order of the pictures", () => {
  const four = ["a", "b", "c", "d"];
  it("is a permutation, the same for the same seed and different for different seeds", () => {
    expect([...shuffleOptions(four, "x")].sort()).toEqual(four);
    expect(shuffleOptions(four, "attempt-1:item-1")).toEqual(shuffleOptions(four, "attempt-1:item-1"));
    const orders = new Set(Array.from({ length: 40 }, (_, i) => shuffleOptions(four, `s${i}`).join("")));
    expect(orders.size).toBeGreaterThan(10);
  });
  it("does not keep the correct picture in one place", () => {
    const pos = new Array(4).fill(0);
    for (let i = 0; i < 400; i++) pos[shuffleOptions(four, `seed-${i}`).indexOf("a")]++;
    for (const n of pos) expect(n).toBeGreaterThan(50);
    expect(four).toEqual(["a", "b", "c", "d"]); // the input is not changed
  });
});
