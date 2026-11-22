import { describe, expect, it } from "vitest";
import { localDateKey } from "./schedule";
import {
  HEARTBEAT, STREAK_RULE, UPLOAD_DEFAULTS, clampHeartbeat, computeStreak, dayCounts, detectFile, goalProgress, isOwnImage, isSafeMarkdownHref, kindAllowed, materialRefs,
  maxBytesFor, parseBlocks, percentOf, sanitizeFileName, searchTextOf, stringifyBlocks, toEmbedUrl, toSafeLink, lessonBlocksSchema,
} from "./learn-core";

const bytes = (...n: (number | string)[]) => Uint8Array.from(n.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));
const pad = (b: Uint8Array, len = 64) => { const o = new Uint8Array(len); o.set(b); return o; };

describe("searchText", () => {
  it("lowercases, unifies apostrophes, keeps Cyrillic and Latin, collapses spaces", () => {
    expect(searchTextOf("O‘zbek  tili", "ʻYangi", null)).toBe("o'zbek tili 'yangi");
    expect(searchTextOf("Грамматика  B1", "Present Simple")).toBe("грамматика b1 present simple");
    expect(searchTextOf("Go'zal")).toBe(searchTextOf("Goʻzal"));
    expect(searchTextOf("x".repeat(5000)).length).toBe(2000);
  });
});

describe("video embeds (YouTube no-cookie and Vimeo only)", () => {
  it("converts the usual YouTube and Vimeo URLs", () => {
    const yt = (u: string) => toEmbedUrl(u)?.url;
    expect(yt("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(yt("https://youtu.be/dQw4w9WgXcQ?t=5")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(yt("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(yt("https://m.youtube.com/shorts/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(toEmbedUrl("https://vimeo.com/123456789")).toEqual({ provider: "vimeo", url: "https://player.vimeo.com/video/123456789" });
    expect(toEmbedUrl("https://player.vimeo.com/video/123456789?h=abc")?.url).toBe("https://player.vimeo.com/video/123456789");
  });
  it("rejects everything else", () => {
    for (const u of [
      "http://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://evil.com/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
      "https://www.youtube.com/watch?v=short", "https://www.youtube.com/watch?v=dQw4w9WgXcQ\" onload=\"x", "javascript:alert(1)", "data:text/html,<script>1</script>",
      "https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ", "https://vimeo.com/abc", "https://vimeo.com.evil.io/123456789", "not a url", "",
    ]) expect(toEmbedUrl(u), u).toBeNull();
  });
  it("plain links are http(s) only", () => {
    expect(toSafeLink("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(toSafeLink("javascript:alert(1)")).toBeNull(); expect(toSafeLink("ftp://x.com")).toBeNull(); expect(toSafeLink("https://u:p@x.com")).toBeNull();
  });
});

describe("markdown rules", () => {
  it("allows safe link schemes only", () => {
    for (const ok of ["https://a.com", "http://a.com", "mailto:a@b.co", "/learn/1", "#top"]) expect(isSafeMarkdownHref(ok), ok).toBe(true);
    for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html;base64,AAA", "vbscript:x", "//evil.com", " javascript:x"]) expect(isSafeMarkdownHref(bad), bad).toBe(false);
  });
  it("images only from our own storage", () => {
    expect(isOwnImage("/api/media/abc123/xyz-9.webp")).toBe(true);
    for (const bad of ["https://evil.com/p.png", "/api/media/../../etc/passwd", "/api/media/a/b.png", "//evil.com/x.webp", "/api/files/avatars/a/b.webp", "/api/media/a/b/c.webp"]) expect(isOwnImage(bad), bad).toBe(false);
  });
});

describe("file validation by magic bytes", () => {
  const ok = (head: Uint8Array, name: string) => detectFile(pad(head), name);
  it("accepts real files of every allowed family", () => {
    expect(ok(bytes("%PDF-1.7\n"), "Book.PDF")).toMatchObject({ ok: true, kind: "PDF", mime: "application/pdf" });
    expect(ok(bytes(0x50, 0x4b, 3, 4, "....word/document.xml"), "a.docx")).toMatchObject({ ok: true, kind: "DOCUMENT", ext: "docx" });
    expect(ok(bytes(0x50, 0x4b, 3, 4, "....ppt/slides"), "a.pptx")).toMatchObject({ ok: true, kind: "DOCUMENT" });
    expect(ok(bytes(0x50, 0x4b, 3, 4, "....xl/workbook"), "a.xlsx")).toMatchObject({ ok: true, kind: "DOCUMENT" });
    expect(ok(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), "old.doc")).toMatchObject({ ok: true, kind: "DOCUMENT" });
    expect(ok(bytes("ID3", 3, 0), "song.mp3")).toMatchObject({ ok: true, kind: "AUDIO", mime: "audio/mpeg" });
    expect(ok(bytes(0xff, 0xfb, 0x90, 0x00), "song.mp3")).toMatchObject({ ok: true });
    expect(ok(bytes(0, 0, 0, 0x18, "ftypM4A "), "a.m4a")).toMatchObject({ ok: true, kind: "AUDIO" });
    expect(ok(bytes("RIFF", 0, 0, 0, 0, "WAVEfmt "), "a.wav")).toMatchObject({ ok: true });
    expect(ok(bytes("OggS", 0), "a.ogg")).toMatchObject({ ok: true });
    expect(ok(bytes(0xff, 0xd8, 0xff, 0xe0), "p.JPG")).toMatchObject({ ok: true, kind: "IMAGE", mime: "image/jpeg" });
    expect(ok(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "p.png")).toMatchObject({ ok: true });
    expect(ok(bytes("RIFF", 0, 0, 0, 0, "WEBPVP8 "), "p.webp")).toMatchObject({ ok: true });
  });
  it("rejects disguised files: the real format must match the extension", () => {
    expect(ok(bytes("MZ", 0x90, 0, 3, 0), "report.pdf")).toEqual({ ok: false, reason: "unsupported" }); // an .exe called .pdf
    expect(ok(bytes("<script>alert(1)</script>"), "x.pdf")).toEqual({ ok: false, reason: "unsupported" });
    expect(ok(bytes("#!/bin/sh\n"), "x.mp3")).toEqual({ ok: false, reason: "unsupported" });
    expect(ok(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "x.pdf")).toEqual({ ok: false, reason: "mismatch" }); // a PNG called .pdf
    expect(ok(bytes("%PDF-1.4"), "x.png")).toEqual({ ok: false, reason: "mismatch" });
    expect(ok(bytes(0x50, 0x4b, 3, 4, "....word/"), "x.xlsx")).toEqual({ ok: false, reason: "mismatch" });
    expect(ok(bytes(0x50, 0x4b, 3, 4, "....nothing useful"), "x.docx")).toEqual({ ok: false, reason: "unsupported" }); // a plain zip
  });
  it("rejects unknown extensions and empty files, even with a valid header", () => {
    expect(ok(bytes("%PDF-1.4"), "x.exe")).toEqual({ ok: false, reason: "unsupported" });
    expect(ok(bytes("%PDF-1.4"), "noextension")).toEqual({ ok: false, reason: "unsupported" });
    expect(detectFile(new Uint8Array(2), "a.pdf")).toEqual({ ok: false, reason: "empty" });
  });
  it("sanitizes display names and strips paths, control and bidi characters", () => {
    expect(sanitizeFileName("../../etc/passwd.pdf")).toBe("passwd.pdf");
    expect(sanitizeFileName("C:\\Users\\a\\Grammar  book.pdf")).toBe("Grammar book.pdf");
    expect(sanitizeFileName("a\u0000b\u202ec.pdf")).toBe("abc.pdf");
    expect(sanitizeFileName("...hidden.mp3")).toBe("hidden.mp3");
    expect(sanitizeFileName("Грамматика Oʻzbek.docx")).toBe("Грамматика Oʻzbek.docx");
    expect(sanitizeFileName("x".repeat(300) + ".pdf").length).toBeLessThanOrEqual(115);
    expect(sanitizeFileName("")).toBe("file");
  });
  it("limits and allowed-type switches", () => {
    expect(maxBytesFor("PDF", UPLOAD_DEFAULTS)).toBe(50 * 1024 * 1024);
    expect(maxBytesFor("IMAGE", UPLOAD_DEFAULTS)).toBe(5 * 1024 * 1024);
    expect(maxBytesFor("AUDIO", { ...UPLOAD_DEFAULTS, docMb: 10 })).toBe(10 * 1024 * 1024);
    expect(kindAllowed("AUDIO", { ...UPLOAD_DEFAULTS, allowAudio: false })).toBe(false);
    expect(kindAllowed("PDF", { ...UPLOAD_DEFAULTS, allowAudio: false })).toBe(true);
  });
});

describe("lesson blocks (versioned)", () => {
  const valid = { v: 1, blocks: [{ id: "a", type: "text", markdown: "# Hi" }, { id: "b", type: "video", url: "https://youtu.be/dQw4w9WgXcQ" }, { id: "c", type: "audio", materialId: "m1" }, { id: "d", type: "attachments", materialIds: ["m2", "m1"] }, { id: "e", type: "vocabulary" }, { id: "f", type: "callout", markdown: "Key" }] };
  it("round-trips and lists referenced materials", () => {
    const p = parseBlocks(JSON.stringify(valid));
    expect(p.blocks).toHaveLength(6);
    expect(parseBlocks(stringifyBlocks(p))).toEqual(p);
    expect(materialRefs(p).sort()).toEqual(["m1", "m2"]);
  });
  it("invalid, unknown-version and corrupt data become an empty lesson, never a crash", () => {
    expect(parseBlocks("not json").blocks).toEqual([]);
    expect(parseBlocks(JSON.stringify({ v: 2, blocks: [] })).blocks).toEqual([]);
    expect(parseBlocks(JSON.stringify({ v: 1, blocks: [{ id: "x", type: "script", src: "x" }] })).blocks).toEqual([]);
    expect(parseBlocks(null).blocks).toEqual([]);
  });
  it("a video block with a non-allowlisted URL does not validate", () => {
    expect(lessonBlocksSchema.safeParse({ v: 1, blocks: [{ id: "b", type: "video", url: "https://evil.com/v" }] }).success).toBe(false);
    expect(lessonBlocksSchema.safeParse({ v: 1, blocks: Array.from({ length: 101 }, (_, i) => ({ id: String(i), type: "vocabulary" })) }).success).toBe(false);
  });
});

describe("progress, daily goal and the study streak (Asia/Tashkent)", () => {
  it("percent is clamped and safe", () => { expect(percentOf(1, 3)).toBe(33); expect(percentOf(0, 0)).toBe(0); expect(percentOf(5, 3)).toBe(100); });
  it("a day counts with 5 minutes of study OR one completed lesson", () => {
    expect(STREAK_RULE.minSeconds).toBe(300);
    expect(dayCounts({ seconds: 299, lessonsCompleted: 0 })).toBe(false);
    expect(dayCounts({ seconds: 300, lessonsCompleted: 0 })).toBe(true);
    expect(dayCounts({ seconds: 10, lessonsCompleted: 1 })).toBe(true);
  });
  it("streak = consecutive counted days ending today or yesterday", () => {
    expect(computeStreak(["2026-03-10", "2026-03-09", "2026-03-08"], "2026-03-10")).toBe(3);
    expect(computeStreak(["2026-03-09", "2026-03-08"], "2026-03-10")).toBe(2); // nothing yet today: yesterday still counts
    expect(computeStreak(["2026-03-08", "2026-03-07"], "2026-03-10")).toBe(0); // missed yesterday
    expect(computeStreak(["2026-03-10", "2026-03-08"], "2026-03-10")).toBe(1); // a gap stops it
    expect(computeStreak([], "2026-03-10")).toBe(0);
    expect(computeStreak(["2026-02-28", "2026-03-01"], "2026-03-01")).toBe(2); // month boundary
    expect(computeStreak(["2026-12-31", "2027-01-01"], "2027-01-01")).toBe(2); // year boundary
  });
  it("the local day changes at 19:00 UTC, so late study counts for the next Tashkent day", () => {
    expect(localDateKey(new Date("2026-03-09T18:59:00Z"))).toBe("2026-03-09");
    expect(localDateKey(new Date("2026-03-09T19:00:00Z"))).toBe("2026-03-10");
    expect(computeStreak([localDateKey(new Date("2026-03-09T19:30:00Z"))], "2026-03-10")).toBe(1);
  });
  it("daily goal progress", () => {
    expect(goalProgress(600, 15)).toEqual({ minutes: 10, goal: 15, percent: 67 });
    expect(goalProgress(5400, 15).percent).toBe(100);
  });
});

describe("heartbeat caps", () => {
  it("first beat adds up to one interval; the client claim is only a hint", () => {
    expect(clampHeartbeat(30, null, 0)).toBe(30);
    expect(clampHeartbeat(9999, null, 0)).toBe(HEARTBEAT.intervalSec);
    expect(clampHeartbeat(10, null, 0)).toBe(10);
  });
  it("too-frequent beats add nothing, long gaps add at most one beat", () => {
    expect(clampHeartbeat(30, 5, 0)).toBe(0);
    expect(clampHeartbeat(30, 14, 0)).toBe(0);
    expect(clampHeartbeat(30, 30, 0)).toBe(30);
    expect(clampHeartbeat(45, 3600, 0)).toBe(HEARTBEAT.maxPerBeatSec); // away for an hour: only one beat's worth
    expect(clampHeartbeat(45, 20, 0)).toBe(20); // never more than the real elapsed time
  });
  it("the daily cap holds, and nonsense is ignored", () => {
    expect(clampHeartbeat(30, 30, HEARTBEAT.maxPerDaySec - 10)).toBe(10);
    expect(clampHeartbeat(30, 30, HEARTBEAT.maxPerDaySec)).toBe(0);
    for (const bad of [0, -5, NaN, Infinity * 0]) expect(clampHeartbeat(bad, 30, 0)).toBe(0);
  });
});
