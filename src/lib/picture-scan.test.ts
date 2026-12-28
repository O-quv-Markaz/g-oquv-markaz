import { describe, expect, it } from "vitest";
import { parseScanStory, parseScanWordList } from "./picture-scan";

// a WORD LIST page as Tesseract reads it: numbered headwords with the transcription in [ ] and the part of speech, then a definition and an example
const WORD_PAGE = `WORD LIST
Unit 1

1. arrive [ə-ráyv] v. to get to a place
   They will arrive at the station at noon.
2. boat [bówt] n. a small ship that carries people on water
   We went out in a boat.
3. harbor [hár-bər] n. a place where ships stay safe
   The harbor was full of boats.
4. look after [lúk áf-tər] phr. v. to take care of
   She looks after her little brother.
5. quiet [kwáy-ət] adj. making very little noise
6. quickly [kwík-lee] adv. in a fast way
10. castle [kás-əl] n. a large old building
`;

describe("WORD LIST text -> new words", () => {
  const r = parseScanWordList(WORD_PAGE);
  it("takes the lines with a word, its transcription in [ ] and a part of speech", () => {
    expect(r.words.map((w) => w.word)).toEqual(["arrive", "boat", "harbor", "look after", "quiet", "quickly", "castle"]);
    expect(r.words[0]).toEqual({ word: "arrive", phonetic: "[ə-ráyv]", pos: "v." });
    expect(r.words[2]).toMatchObject({ phonetic: "[hár-bər]", pos: "n." });
    expect(r.words[3]).toMatchObject({ word: "look after", pos: "phr." });
    expect(r.words.slice(4).map((w) => w.pos)).toEqual(["adj.", "adv.", "n."]);
  });
  it("does not take example sentences, definitions or the page heading", () => {
    const all = r.words.map((w) => w.word.toLowerCase());
    for (const bad of ["they", "we", "the", "she", "word list", "unit", "a", "to"]) expect(all).not.toContain(bad);
    expect(r.words).toHaveLength(7);
    expect(r.skipped).toBeGreaterThan(0); // the heading, the examples and the definition lines are counted as skipped
  });
  it("copes with OCR noise: brackets read as ( ) | , a missing number or dot, two entries on one line", () => {
    const noisy = parseScanWordList("1 arrive (ə-ráyv) v. to get\n2. boat |bówt| n. a ship\n3) harbor [hár-bər]  n. a port\nl2. castle [kás-əl] n. old building\n4. quiet [kwáy-ət] adj. still   5. quickly [kwík-lee] adv. fast");
    expect(noisy.words.map((w) => w.word)).toEqual(["arrive", "boat", "harbor", "castle", "quiet", "quickly"]);
  });
  it("a line without a transcription or without a part of speech is not a word; a repeated word is taken once; part of speech pairs are kept", () => {
    const x = parseScanWordList("1. arrive [ə-ráyv] to get there\n2. boat n. a ship\nThe boat [bówt] was small.\n3. record [rék-ərd] n./v. a note\n4. arrive [ə-ráyv] v. again\n5. Arrive [ə-ráyv] v. once more");
    expect(x.words.map((w) => w.word)).toEqual(["record", "arrive"]); // the first "arrive" had no part of speech; the last one is a repeat
    expect(x.words[0]!.pos).toBe("n./v.");
  });
  it("an empty or unreadable text gives no words", () => {
    expect(parseScanWordList("").words).toEqual([]);
    expect(parseScanWordList("lorem ipsum dolor sit amet\nsome other text").words).toEqual([]);
  });
});

const STORY_PAGE = `A Day at the Harbor

Tom arrived at the harbor early. His boat was
small and old. Mr. Lee waved from the
dock.

"Good morning!" said Mr. Lee. Tom smiled and
went to the boat-
house.
4
4000 Essential English Words 1
`;

describe("page marks put by the browser", () => {
  it("are not words and not sentences", () => {
    expect(parseScanWordList("--- page 8 ---\n1. arrive [ə-ráyv] v. to get\n\n--- page 9 ---\n2. boat [bówt] n. a ship").words.map((w) => w.word)).toEqual(["arrive", "boat"]);
    expect(parseScanStory("--- page 12 ---\nA Day\n\nTom came. He sat.").sentences).toEqual(["Tom came.", "He sat."]);
  });
});

describe("story text -> title and sentences", () => {
  const r = parseScanStory(STORY_PAGE);
  it("keeps the title apart; it is not a sentence", () => {
    expect(r.title).toBe("A Day at the Harbor");
    expect(r.sentences).not.toContain("A Day at the Harbor");
    expect(r.body).not.toContain("A Day at the Harbor");
  });
  it("cuts the story into sentences (wrapped lines joined, Mr. is not an end, hyphenation at the line end is repaired)", () => {
    expect(r.sentences).toEqual([
      "Tom arrived at the harbor early.",
      "His boat was small and old.",
      "Mr. Lee waved from the dock.",
      "\"Good morning!\" said Mr. Lee.",
      "Tom smiled and went to the boathouse.",
    ]);
  });
  it("drops page numbers and the book footer", () => {
    expect(r.body).not.toMatch(/Essential|\b4\b/);
  });
  it("a text without a title has none; a first paragraph that is a full sentence is a sentence", () => {
    const x = parseScanStory("Tom arrived at the harbor early.\n\nHis boat was small.");
    expect(x.title).toBe(""); expect(x.sentences).toHaveLength(2);
    const y = parseScanStory("The Lost Key\nA boy found a key in the garden. He took it home.");
    expect(y.title).toBe("The Lost Key"); expect(y.sentences).toEqual(["A boy found a key in the garden.", "He took it home."]);
  });
  it("a single title line alone is not turned into a story; an empty text gives nothing", () => {
    expect(parseScanStory("A Day at the Harbor").title).toBe("");
    expect(parseScanStory("").sentences).toEqual([]);
  });
  it("a lone | read for I is repaired", () => {
    expect(parseScanStory("Tom said, \"Yes. | am here.\" He left.").body).toContain("I am here");
  });
});
