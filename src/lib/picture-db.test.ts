import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDocx, realBook, sampleUnit } from "../test/docx-builder";
import { createTestSchema } from "../test/test-db";

vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn() }));
const testDb = createTestSchema("picture");
const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), "pic-"));
process.env.DATABASE_URL = testDb.url; process.env.STORAGE_DIR = storageDir;
process.env.GEMINI_API_KEY = "test-gemini-key"; process.env.CLOUDFLARE_ACCOUNT_ID = "acct"; process.env.CLOUDFLARE_AI_TOKEN = "test-cf-token";

type Db = typeof import("./db")["db"];
let db: Db, P: typeof import("./picture-db"), Core: typeof import("./picture-core"), Pdf: typeof import("./picture-pdf");
const NOW = new Date("2027-04-05T08:00:00Z");
let n = 0; const phone = () => `+99890990${String(++n).padStart(4, "0")}`;
const mk = (role: string, name: string) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: phone(), passwordHash: "x" } });
const who = (u: { id: string; role: string }) => ({ id: u.id, role: u.role });
let admin: any, teacher: any, parent: any, s1: any, s2: any, s3: any, gA: any, gB: any, sectionId = "", bookId = "";

/** A fake Gemini + Cloudflare. `gemini` decides the answer to each call, `images` the answer to each picture. */
const png = async () => (await sharp({ create: { width: 64, height: 64, channels: 3, background: "#3a9" } }).png().toBuffer()).toString("base64");
type Behaviour = { gemini?: (call: number, indexes: number[]) => Response; images?: (call: number) => Response };
function fakeFetch(b: Behaviour) {
  const log = { gemini: 0, images: 0, urls: [] as string[], headers: [] as Record<string, string>[], bodies: [] as string[] };
  const f = (async (url: string, init: RequestInit) => {
    log.urls.push(String(url)); log.headers.push(init.headers as Record<string, string>); log.bodies.push(String(init.body));
    if (String(url).includes("generativelanguage")) {
      const text = JSON.parse(String(init.body)).contents[0].parts[0].text as string;
      const idx = [...text.matchAll(/^(\d+)\. "/gm)].map((m) => Number(m[1]));
      return (b.gemini ?? (() => good(idx)))(++log.gemini, idx);
    }
    return (b.images ?? (() => okImage.clone()))(++log.images);
  }) as unknown as typeof fetch;
  return { f, log };
}
const option = (kind: string, k: number) => ({ kind, text: `variant ${k} ${kind}`, imagePrompt: `scene ${k} ${kind}`, note: kind === "CORRECT" ? "" : `differs in ${kind.toLowerCase()}` });
const itemJson = (index: number) => ({ index, question: "Which picture matches the sentence?", scenePrompt: `big scene of sentence ${index}`, options: [option("CORRECT", 1), option("PLACE", 2), option("TIME", 3), option("ACTION", 4)] });
const gem = (obj: unknown) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: typeof obj === "string" ? obj : JSON.stringify(obj) }] } }] }), { status: 200 });
const good = (idx: number[]) => gem({ character: "A boy with a red cap and a blue coat", items: idx.map(itemJson) });
let okImage: Response;
const imgOk = async () => new Response(JSON.stringify({ success: true, result: { image: await png() } }), { status: 200 });
const quota = () => new Response(JSON.stringify({ success: false, errors: [{ code: 4006, message: "you have used up your daily free allocation of 10,000 neurons" }] }), { status: 429 });

beforeAll(async () => {
  // (the pause between two tries on a Gemini model is switched off for the tests: aiTiming.waitMs = 0 below)
  execSync("pnpm exec prisma migrate deploy", { env: { ...process.env }, stdio: "pipe" });
  db = (await import("./db")).db; P = await import("./picture-db"); (await import("./picture-ai")).aiTiming.waitMs = 0; Core = await import("./picture-core"); Pdf = await import("./picture-pdf");
  admin = await mk("ADMIN", "Admin"); teacher = await mk("TEACHER", "Teacher"); parent = await mk("PARENT", "Parent");
  s1 = await mk("STUDENT", "Student One"); s2 = await mk("STUDENT", "Student Two"); s3 = await mk("STUDENT", "Student Three");
  gA = await db.group.create({ data: { name: "Group A", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  gB = await db.group.create({ data: { name: "Group B", teacherId: teacher.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  await db.enrollment.create({ data: { studentId: s1.id, groupId: gA.id } });
  await db.enrollment.create({ data: { studentId: s2.id, groupId: gB.id } });
  okImage = await imgOk();
});
afterAll(async () => { await db.$disconnect(); await testDb.drop(); fs.rmSync(storageDir, { recursive: true, force: true }); });

const fx = (f: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, "__fixtures__", f)));

describe("the book (admin only)", () => {
  it("reads a PDF, cuts it into units and saves the units with their new words", async () => {
    const r = await Pdf.extractPdfPages(fx("book.pdf"));
    expect(r.ok).toBe(true); if (!r.ok) return;
    const parsed = Core.parseBook(r.pages);
    expect(parsed.units.map((u) => u.unit)).toEqual([1, 2]);
    expect(parsed.units[0]!.words.map((w) => w.word)).toEqual(["arrive", "boat", "harbor", "castle"]);
    expect(await P.saveBook(who(teacher), { title: "T", originalName: "b.pdf", pages: 6, sizeBytes: 5 }, parsed)).toMatchObject({ ok: false, code: "forbidden" });
    const saved = await P.saveBook(who(admin), { title: "Test book", originalName: "book.pdf", pages: 6, sizeBytes: 5000 }, parsed);
    expect(saved.ok).toBe(true); if (!saved.ok) return;
    bookId = saved.id;
    const sec = await db.bookSection.findFirstOrThrow({ where: { bookId, unit: 1 }, include: { words: true } });
    sectionId = sec.id;
    expect(sec.words).toHaveLength(4); expect(sec.storyText).toContain("Tom arrived");
    expect(await db.auditLog.count({ where: { action: "picture.book.upload", entityId: bookId } })).toBe(1);
  });
  it("a scanned PDF (no text layer) and a file that is not a PDF give a clear error", async () => {
    expect(await Pdf.extractPdfPages(fx("scan.pdf"))).toEqual({ ok: false, code: "scanned" });
    expect(await Pdf.extractPdfPages(new Uint8Array(Buffer.from("this is not a pdf at all, just text")))).toEqual({ ok: false, code: "badPdf" });
  });
  it("only the admin sees the books and their text", async () => {
    expect(await P.listBooks(who(admin))).toHaveLength(1);
    for (const u of [teacher, s1, parent]) expect(await P.listBooks(who(u))).toBeNull();
  });
});

describe("choosing the sentences", () => {
  let ex = "";
  it("takes only sentences with a new word and reports the numbers; other roles are refused", async () => {
    expect(await P.createExercise(who(teacher), sectionId)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await P.createExercise(who(s1), sectionId)).toMatchObject({ ok: false, code: "forbidden" });
    const r = await P.createExercise(who(admin), sectionId); if (!r.ok) throw new Error("create"); ex = r.id;
    const e = (await P.getExerciseAdmin(who(admin), ex))!;
    expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "His boat was small.", "Two boats were already there."]); // boathouse is NOT a "boat"
    expect(e.report).toMatchObject({ words: 4, picked: 3, foundWords: 3, missing: ["castle"] });
    expect(e.items[0]!.marks.map((m) => m.word)).toEqual(["arrive", "harbor"]); // both new words of one sentence are marked
  });
  it("nothing goes on until the admin confirms; unticked sentences are dropped", async () => {
    expect(await P.makeVariants(who(admin), ex, {})).toMatchObject({ ok: false, code: "wrongState" });
    const items = (await P.getExerciseAdmin(who(admin), ex))!.items;
    expect(await P.setItemSelected(who(teacher), items[1]!.id, false)).toMatchObject({ ok: false, code: "forbidden" });
    await P.setItemSelected(who(admin), items[1]!.id, false);
    expect(await P.confirmSentences(who(admin), ex)).toMatchObject({ ok: true, count: 2 });
    const after = (await P.getExerciseAdmin(who(admin), ex))!;
    expect(after.status).toBe("CONFIRMED"); expect(after.items.map((i) => i.order)).toEqual([0, 1]);
    expect(await P.confirmSentences(who(admin), ex)).toMatchObject({ ok: false, code: "wrongState" });
  });
  it("an exercise needs at least one sentence", async () => {
    const r = await P.createExercise(who(admin), sectionId); if (!r.ok) throw new Error();
    for (const i of (await P.getExerciseAdmin(who(admin), r.id))!.items) await P.setItemSelected(who(admin), i.id, false);
    expect(await P.confirmSentences(who(admin), r.id)).toMatchObject({ ok: false, code: "noSentences" });
    await P.deleteExercise(who(admin), r.id);
  });

  describe("variants from Gemini", () => {
    it("asks again when the JSON is broken (at most twice), then reports the error", async () => {
      const bad = fakeFetch({ gemini: () => gem("sorry, I cannot do this") });
      const r = await P.makeVariants(who(admin), ex, { fetch: bad.f });
      expect(r).toMatchObject({ ok: false, code: "failed" });
      expect(bad.log.gemini).toBe(3); // the first answer + two more tries, never more
      expect((await P.getExerciseAdmin(who(admin), ex))!.error).toMatch(/after 3 tries/);
      expect((await P.getExerciseAdmin(who(admin), ex))!.status).toBe("CONFIRMED");
    });
    it("keeps the good items and asks again only for the broken ones", async () => {
      const f = fakeFetch({ gemini: (call, idx) => call === 1 ? gem({ character: "A girl in a green dress", items: [itemJson(0), { index: 1, question: "q?", options: [option("CORRECT", 1), option("CORRECT", 2), option("TIME", 3), option("ACTION", 4)] }] }) : good(idx) });
      const r = await P.makeVariants(who(admin), ex, { fetch: f.f });
      expect(r.ok).toBe(true); expect(f.log.gemini).toBe(2);
      expect(JSON.parse(f.log.bodies[1]!).contents[0].parts[0].text).toContain('1. "'); // the second call asked for the broken sentence only
      expect(JSON.parse(f.log.bodies[1]!).contents[0].parts[0].text).not.toContain('0. "');
    });
    it("the key goes in a header, never in the address or the body", async () => {
      const f = fakeFetch({}); await P.makeVariants(who(admin), ex, { fetch: f.f });
      expect(f.log.urls[0]).not.toContain("test-gemini-key"); expect(f.log.bodies[0]).not.toContain("test-gemini-key");
      expect(f.log.headers[0]!["x-goog-api-key"]).toBe("test-gemini-key");
      const e = (await P.getExerciseAdmin(who(admin), ex))!;
      expect(e.status).toBe("DRAFT"); expect(e.character).toBe("A boy with a red cap and a blue coat");
      expect(e.items.every((i) => i.options.length === 4 && i.options.filter((o) => o.isCorrect).length === 1)).toBe(true);
    });
    it("a quota answer is reported as quota", async () => {
      const f = fakeFetch({ gemini: () => new Response("{}", { status: 429 }) });
      expect(await P.makeVariants(who(admin), ex, { fetch: f.f })).toMatchObject({ ok: false, code: "quota" });
      expect(f.log.gemini).toBe(4); // two tries on the main model, two on the fallback model, then the admin sees it
    });
    it("the report names the model that wrote the variants; when the main model was busy the fallback is named", async () => {
      const ok = fakeFetch({}); expect(await P.makeVariants(who(admin), ex, { fetch: ok.f })).toMatchObject({ ok: true });
      expect(ok.log.urls[0]).toContain("models/gemini-3.5-flash:generateContent");
      expect((await P.getExerciseAdmin(who(admin), ex))!.report.variants).toEqual({ model: "gemini-3.5-flash", fallback: false });
      const busy = fakeFetch({ gemini: (call) => call <= 2 ? new Response(JSON.stringify({ error: { code: 503, status: "UNAVAILABLE", message: "high demand" } }), { status: 503 }) : good([0, 1, 2]) });
      expect(await P.makeVariants(who(admin), ex, { fetch: busy.f })).toMatchObject({ ok: true });
      expect(busy.log.urls.map((u) => /models\/([^:]+):/.exec(u)![1])).toEqual(["gemini-3.5-flash", "gemini-3.5-flash", "gemini-3.5-flash-lite"]);
      expect((await P.getExerciseAdmin(who(admin), ex))!.report.variants).toEqual({ model: "gemini-3.5-flash-lite", fallback: true });
      const rows = await db.auditLog.findMany({ where: { action: "picture.variants.make", entityId: ex }, orderBy: { createdAt: "asc" } });
      expect(rows.map((r) => JSON.parse(r.metadata))).toEqual(expect.arrayContaining([expect.objectContaining({ model: "gemini-3.5-flash-lite", fallback: true })]));
    });
  });

  describe("pictures from Cloudflare", () => {
    it("shows progress, stops on quota with the rest waiting, and continues later", async () => {
      expect(await P.imageProgress(who(admin), ex)).toMatchObject({ total: 10, done: 0, pending: 10 });
      const lim = fakeFetch({ images: (call) => call <= 3 ? okImage.clone() : quota() });
      const r = await P.generateImagesStep(who(admin), ex, { concurrency: 1 }, { fetch: lim.f });
      expect(r).toMatchObject({ ok: true, stop: "quota", progress: { done: 3, failed: 0, pending: 7, total: 10 } });
      expect(lim.log.headers[0]!.authorization).toBe("Bearer test-cf-token");
      expect(lim.log.urls[0]).toContain("@cf/black-forest-labs/flux-1-schnell"); expect(lim.log.urls[0]).not.toContain("test-cf-token");
      const prompt = JSON.parse(lim.log.bodies[0]!).prompt as string;
      expect(prompt).toContain("A boy with a red cap"); expect(prompt).toContain("big scene of sentence 0"); // the sentence scene is drawn first expect(prompt).toContain("flat cartoon illustration, bright colors, simple background, no text, no words, no letters");
      const ok = fakeFetch({});
      const r2 = await P.generateImagesStep(who(admin), ex, { concurrency: 2 }, { fetch: ok.f });
      expect(r2).toMatchObject({ ok: true, stop: "done", progress: { done: 10, pending: 0 } });
      expect(ok.log.images).toBe(7); // only the missing ones were drawn
    });
    it("a failed picture is listed and comes back with 'continue'; a single picture can be redrawn", async () => {
      const first = (await P.getExerciseAdmin(who(admin), ex))!.items[0]!.options[0]!;
      const f = fakeFetch({ images: () => new Response(JSON.stringify({ success: false, errors: [{ code: 3030, message: "flagged" }] }), { status: 400 }) });
      expect(await P.regenerateOption(who(admin), first.id, { fetch: f.f })).toMatchObject({ ok: false, code: "failed" });
      expect(await P.imageProgress(who(admin), ex)).toMatchObject({ done: 9, failed: 1, failedIds: [first.id] });
      expect(await P.generateImagesStep(who(admin), ex, {}, { fetch: fakeFetch({}).f })).toMatchObject({ stop: "done", progress: { failed: 1 } }); // not retried unless asked
      expect(await P.generateImagesStep(who(admin), ex, { retry: true }, { fetch: fakeFetch({}).f })).toMatchObject({ stop: "done", progress: { done: 10, failed: 0 } });
      const before = (await db.pictureOption.findUniqueOrThrow({ where: { id: first.id } })).imageKey!;
      expect((await P.regenerateOption(who(admin), first.id, { fetch: fakeFetch({}).f })).ok).toBe(true);
      const after = (await db.pictureOption.findUniqueOrThrow({ where: { id: first.id } })).imageKey!;
      expect(after).not.toBe(before); expect(fs.existsSync(path.join(storageDir, before))).toBe(false); expect(fs.existsSync(path.join(storageDir, after))).toBe(true);
      expect(after).toMatch(/^ps\/.+\.webp$/);
    });
    it("every sentence has its own big picture, a fifth one, different from all four variants; it can be redrawn", async () => {
      const item = (await P.getExerciseAdmin(who(admin), ex))!.items[0]!;
      const row = await db.pictureItem.findUniqueOrThrow({ where: { id: item.id }, include: { options: true } });
      expect(row.sceneStatus).toBe("DONE"); expect(row.sceneKey).toMatch(/^ps\/.+\.webp$/);
      expect(row.options.map((o) => o.imageKey)).not.toContain(row.sceneKey);
      expect(row.scenePrompt).toBe("big scene of sentence 0");
      expect(await P.regenerateScene(who(teacher), item.id)).toMatchObject({ ok: false, code: "forbidden" });
      expect((await P.regenerateScene(who(admin), item.id, { fetch: fakeFetch({}).f })).ok).toBe(true);
      const after = await db.pictureItem.findUniqueOrThrow({ where: { id: item.id } });
      expect(after.sceneKey).not.toBe(row.sceneKey); expect(fs.existsSync(path.join(storageDir, row.sceneKey!))).toBe(false); expect(fs.existsSync(path.join(storageDir, after.sceneKey!))).toBe(true);
    });
    it("the admin can correct the text of a variant; a teacher cannot", async () => {
      const o = (await P.getExerciseAdmin(who(admin), ex))!.items[0]!.options[1]!;
      expect(await P.editOption(who(teacher), o.id, { text: "hack" })).toMatchObject({ ok: false, code: "forbidden" });
      expect((await P.editOption(who(admin), o.id, { text: "  Tom is at the station.  " })).ok).toBe(true);
      expect((await db.pictureOption.findUniqueOrThrow({ where: { id: o.id } })).text).toBe("Tom is at the station.");
      expect(await P.editOption(who(admin), o.id, { text: "x" })).toMatchObject({ ok: false, code: "invalid" });
    });
  });

  describe("publishing and the student side", () => {
    it("needs finished pictures and at least one group; then only that group sees it", async () => {
      expect(await P.publishExercise(who(teacher), ex, [gA.id])).toMatchObject({ ok: false, code: "forbidden" });
      expect(await P.publishExercise(who(admin), ex, [])).toMatchObject({ ok: false, code: "noGroups" });
      expect(await P.publishExercise(who(admin), ex, ["nope"])).toMatchObject({ ok: false, code: "invalid" });
      expect((await P.publishExercise(who(admin), ex, [gA.id])).ok).toBe(true);
      expect((await P.availableExercises(who(s1))).map((x) => x.id)).toEqual([ex]);
      expect(await P.availableExercises(who(s2))).toEqual([]); // another group
      expect(await P.availableExercises(who(s3))).toEqual([]); // no group
      expect(await P.availableExercises(who(teacher))).toEqual([]); expect(await P.availableExercises(who(parent))).toEqual([]);
      expect(await P.playView(who(s2), ex)).toMatchObject({ ok: false, code: "notFound" });
      expect(await P.playView(who(s3), ex)).toMatchObject({ ok: false, code: "notFound" });
    });
    it("a group the student left gives nothing, a draft is hidden", async () => {
      await db.enrollment.updateMany({ where: { studentId: s1.id }, data: { status: "LEFT" } });
      expect(await P.availableExercises(who(s1))).toEqual([]);
      await db.enrollment.updateMany({ where: { studentId: s1.id }, data: { status: "ACTIVE" } });
      await P.unpublishExercise(who(admin), ex);
      expect(await P.availableExercises(who(s1))).toEqual([]);
      await P.publishExercise(who(admin), ex, [gA.id]);
    });
    it("pictures: the admin and the right student see them; others do not", async () => {
      const item = (await P.getExerciseAdmin(who(admin), ex))!.items[0]!; const opt = item.options[2]!;
      expect(await P.readOptionImage(who(admin), opt.id)).not.toBeNull();
      expect(await P.readOptionImage(who(s1), opt.id)).not.toBeNull();
      expect(await P.readItemImage(who(s1), item.id)).not.toBeNull();
      const scene = fs.readFileSync(path.join(storageDir, (await db.pictureItem.findUniqueOrThrow({ where: { id: item.id } })).sceneKey!));
      const right = await db.pictureOption.findFirstOrThrow({ where: { itemId: item.id, isCorrect: true } });
      expect(Buffer.compare((await P.readItemImage(who(s1), item.id))!, scene)).toBe(0); // the hero is the scene picture, not the right answer's picture
      expect(right.imageKey).not.toBe((await db.pictureItem.findUniqueOrThrow({ where: { id: item.id } })).sceneKey);
      for (const u of [s2, s3, teacher, parent]) { expect(await P.readOptionImage(who(u), opt.id), u.role).toBeNull(); expect(await P.readItemImage(who(u), item.id)).toBeNull(); }
    });
    it("the page data never says which picture is right and never carries the book text", async () => {
      const v = await P.playView(who(s1), ex, NOW); if (!v.ok || v.finished) throw new Error("view");
      const json = JSON.stringify(v);
      expect(v.current.options).toHaveLength(4); expect(v.current.sentence).toBe("Tom arrived at the harbor early.");
      for (const bad of ["isCorrect", "CORRECT", "imagePrompt", "variant 1", "Tom looked at the boathouse", "storyText", "WORD LIST"]) expect(json).not.toContain(bad);
      const again = await P.playView(who(s1), ex, NOW); if (!again.ok || again.finished) throw new Error();
      expect(again.current.options.map((o) => o.id)).toEqual(v.current.options.map((o) => o.id)); // a reload does not reshuffle
    });
    it("answering: instant verdict, the right one and a short note when wrong; one answer per sentence; the score is kept", async () => {
      const v = await P.playView(who(s1), ex, NOW); if (!v.ok || v.finished) throw new Error();
      const item = (await P.getExerciseAdmin(who(admin), ex))!.items[0]!;
      const wrong = item.options.find((o) => o.kind === "PLACE")!, right = item.options.find((o) => o.isCorrect)!;
      expect(await P.answerItem(who(s2), v.attemptId, item.id, wrong.id, NOW)).toMatchObject({ ok: false, code: "notFound" }); // somebody else's attempt
      const a = await P.answerItem(who(s1), v.attemptId, item.id, wrong.id, NOW);
      expect(a).toMatchObject({ ok: true, feedback: { correct: false, correctOptionId: right.id, kind: "PLACE", note: "differs in place", finished: false } });
      expect(await P.answerItem(who(s1), v.attemptId, item.id, right.id, NOW)).toMatchObject({ ok: false, code: "already" });
      expect(await P.answerItem(who(s1), v.attemptId, item.id, "nope", NOW)).toMatchObject({ ok: false });
      const v2 = await P.playView(who(s1), ex, NOW); if (!v2.ok || v2.finished) throw new Error();
      expect(v2.answered).toBe(1); expect(v2.current.number).toBe(2);
      const item2 = (await P.getExerciseAdmin(who(admin), ex))!.items[1]!;
      const last = await P.answerItem(who(s1), v.attemptId, item2.id, item2.options.find((o) => o.isCorrect)!.id, NOW);
      expect(last).toMatchObject({ ok: true, feedback: { correct: true, finished: true, score: 1 } });
      const att = await db.pictureAttempt.findFirstOrThrow({ where: { studentId: s1.id } });
      expect(att).toMatchObject({ score: 1, total: 2 }); expect(att.finishedAt).not.toBeNull();
      expect(await db.pictureAnswer.count({ where: { attemptId: att.id } })).toBe(2);
      const res = await P.playView(who(s1), ex, NOW); expect(res).toMatchObject({ ok: true, finished: true, score: 1 });
      expect(await P.answerItem(who(s1), v.attemptId, item.id, right.id, NOW)).toMatchObject({ ok: false, code: "finished" });
    });
    it("a student can play again (a new attempt); in-use exercises cannot be deleted", async () => {
      const v = await P.playView(who(s1), ex, NOW, { newAttempt: true }); expect(v).toMatchObject({ ok: true, finished: false, answered: 0 });
      expect(await db.pictureAttempt.count({ where: { studentId: s1.id } })).toBe(2);
      expect(await P.deleteExercise(who(admin), ex)).toMatchObject({ ok: false, code: "inUse" });
      expect(await P.deleteBook(who(admin), bookId)).toMatchObject({ ok: false, code: "inUse" });
    });
    it("changes are audited", async () => {
      for (const a of ["picture.exercise.create", "picture.exercise.confirm", "picture.variants.make", "picture.images.step", "picture.exercise.publish", "picture.option.edit"]) expect(await db.auditLog.count({ where: { action: a } }), a).toBeGreaterThan(0);
    });
  });
});

describe("keys stay on the server", () => {
  it("without keys the steps report it instead of crashing", async () => {
    const g = process.env.GEMINI_API_KEY, c = process.env.CLOUDFLARE_AI_TOKEN;
    delete process.env.GEMINI_API_KEY; delete process.env.CLOUDFLARE_AI_TOKEN;
    const r = await P.createExercise(who(admin), sectionId); if (!r.ok) throw new Error();
    const items = (await P.getExerciseAdmin(who(admin), r.id))!.items; expect(items.length).toBeGreaterThan(0);
    await P.confirmSentences(who(admin), r.id);
    expect(await P.makeVariants(who(admin), r.id, {})).toMatchObject({ ok: false, code: "noKey" });
    process.env.GEMINI_API_KEY = g; process.env.CLOUDFLARE_AI_TOKEN = c;
  });
  it("no client file mentions a key", () => {
    const root = path.join(__dirname, "..");
    const hits: string[] = [];
    const walk = (d: string) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && /GEMINI_API_KEY|CLOUDFLARE_AI_TOKEN/.test(fs.readFileSync(p, "utf8")) && !/picture-ai(\.test)?\.ts$|picture-db\.test\.ts$|picture-pdf/.test(p)) hits.push(path.relative(root, p)); } };
    walk(root);
    expect(hits).toEqual([]);
  });
});

describe("scanned book (OCR by Gemini vision, page by page)", () => {
  const pic = (n = 1) => Array.from({ length: n }, (_, i) => Buffer.from(`jpeg-${i}`));
  const w = (n: number, kind = "WORD_LIST", from = 0) => ({ kind, words: ["arrive", "boat", "harbor", "castle", "river", "bridge", "garden", "window", "island", "forest"].slice(from, from + n).map((word) => ({ word, phonetic: `/${word}/`, pos: "n." })) });
  const st = (kind = "STORY") => ({ kind, sentences: [
    { text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] }, { text: "His boat was small and old.", bold: [] },
    { text: "A seagull sang a happy song.", bold: ["seagull"] }, { text: "It was a quiet day.", bold: [] }] });
  /** Answers by part: the WORD LIST prompt or the story prompt; one answer per call in order (the last one repeats). */
  function pages(words: unknown[], story: unknown[]) {
    const queue = { words: [...words], story: [...story] }, calls = { words: 0, story: 0 }, bodies: { text: string; pics: number }[] = [];
    const f = (async (_url: string, init: RequestInit) => {
      const parts = JSON.parse(String(init.body)).contents[0].parts as { text?: string; inline_data?: unknown }[];
      const text = parts[0]!.text!, part = text.includes('"words": [') ? "words" : "story";
      bodies.push({ text, pics: parts.filter((x) => x.inline_data).length });
      calls[part]++;
      const q = queue[part]; const a = q.length > 1 ? q.shift() : q[0];
      return typeof a === "function" ? (a as () => Response)() : gem(a);
    }) as unknown as typeof fetch;
    return { f, calls, bodies };
  }
  let number = 0;
  const nextBook = () => ++number + 40;
  const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
  const errs = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const logs = () => info.mock.calls.map((c) => c.join(" ")).join("\n");

  it("every page is its own Gemini call; the kind is only a warning, the words are kept; only the text is saved", async () => {
    const book = nextBook(); info.mockClear();
    const fx = pages([w(6, "EXERCISE"), w(4, "WORD_LIST", 6)], [st()]);
    const r = await P.readOcrPart(who(admin), { number: book, title: "Scanned book", unit: 1, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: fx.f });
    expect(r).toMatchObject({ ok: true, count: 10, warnings: [{ page: 8, kind: "EXERCISE", expected: "WORD_LIST" }] });
    expect(fx.calls.words).toBe(2); expect(fx.bodies.map((b) => b.pics)).toEqual([1, 1]); // two pages are never in one request
    const s = await P.readOcrPart(who(admin), { number: book, unit: 1, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: fx.f });
    expect(s).toMatchObject({ ok: true, count: 4, warnings: [] });
    expect(fx.calls.story).toBe(1); expect(fx.bodies[2]!.pics).toBe(1);
    // the log says, for each page: its number, the kind Gemini gave and how many came out
    expect(logs()).toContain("part=words page=8 kind=EXERCISE words=6"); expect(logs()).toContain("part=words page=9 kind=WORD_LIST words=4"); expect(logs()).toContain("part=story page=12 kind=STORY sentences=4");
    const sec = await db.bookSection.findFirstOrThrow({ where: { unit: 1, book: { number: book } }, include: { words: { orderBy: { order: "asc" } }, book: true } });
    expect(sec).toMatchObject({ source: "OCR", wordPages: "8-9", storyPages: "12", warnings: "" });
    expect(sec.book).toMatchObject({ title: "Scanned book", number: book, pages: 0 });
    expect(sec.words).toHaveLength(10); expect(sec.words[0]).toMatchObject({ word: "arrive", phonetic: "/arrive/", pos: "n." });
    expect(sec.storyText).toBe("Tom arrived at the harbor early. His boat was small and old. A seagull sang a happy song. It was a quiet day.");
    const dump = JSON.stringify(sec) + JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: "picture.ocr" } } }));
    expect(dump).not.toContain(Buffer.from("jpeg-0").toString("base64")); expect(dump).not.toContain("inline_data");
    expect(fs.existsSync(path.join(storageDir, "ocr"))).toBe(false);
  });

  it("the prompts say what the pages look like", async () => {
    const fx = pages([w(6)], [st()]);
    await P.readOcrPart(who(admin), { number: nextBook(), unit: 1, part: "words", from: 8, to: 8, images: pic(1) }, { fetch: fx.f });
    await P.readOcrPart(who(admin), { number: number + 40, unit: 1, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: fx.f });
    expect(fx.bodies[0]!.text).toMatch(/every new word \(headword\) is printed in BOLD/); expect(fx.bodies[0]!.text).toMatch(/phonetic transcription/); expect(fx.bodies[0]!.text).toMatch(/example sentence/);
    expect(fx.bodies[0]!.text).toMatch(/ALWAYS read it as asked/);
    expect(fx.bodies[1]!.text).toMatch(/title and then the story text/); expect(fx.bodies[1]!.text).toMatch(/new words of the unit are printed in BOLD/);
  });

  it("fewer than 5 words in all is a bad read: the thin pages are read again", async () => {
    const book = nextBook(); info.mockClear();
    const fx = pages([w(1), w(0, "OTHER"), w(9), w(0, "OTHER")], [st()]);
    const r = await P.readOcrPart(who(admin), { number: book, unit: 1, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: fx.f });
    expect(r).toMatchObject({ ok: true, count: 9 });
    expect(fx.calls.words).toBe(4); // page 8 and 9, then both again
    expect(fx.bodies[2]!.text).toContain("previous read of this page found only 1"); expect(fx.bodies[3]!.text).toContain("found only 0");
    expect(logs()).toContain("page=8 kind=WORD_LIST words=9"); // the better read of page 8 is the one kept
  });
  it("still too few after all the tries is an error with the numbers, and nothing is saved", async () => {
    const book = nextBook(); info.mockClear(); errs.mockClear();
    const fx = pages([w(1), w(0, "EXERCISE")], [st()]);
    const r = await P.readOcrPart(who(admin), { number: book, unit: 1, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: fx.f });
    expect(r).toMatchObject({ ok: false, code: "ocrEmpty", message: expect.stringContaining("Only 1 words") });
    expect(!r.ok && r.message).toContain("page 8: kind=WORD_LIST, 1"); expect(!r.ok && r.message).toContain("page 9: kind=EXERCISE, 0");
    expect(fx.calls.words).toBe(6); // 2 pages, three reads each
    expect(await db.pictureBook.count({ where: { number: book } })).toBe(0);
    expect(errs.mock.calls.join("\n")).toContain("only 1 words (need 5)");
  });
  it("a story without any sentence is read again, then it is an error", async () => {
    const book = nextBook();
    const again = pages([w(6)], [{ kind: "OTHER", sentences: [] }, st()]);
    expect(await P.readOcrPart(who(admin), { number: book, unit: 1, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: again.f })).toMatchObject({ ok: true, count: 4 });
    expect(again.calls.story).toBe(2);
    const none = pages([w(6)], [{ kind: "STORY", sentences: [] }]);
    expect(await P.readOcrPart(who(admin), { number: book, unit: 2, part: "story", from: 12, to: 13, images: pic(2) }, { fetch: none.f })).toMatchObject({ ok: false, code: "ocrEmpty" });
    expect(none.calls.story).toBe(6);
    expect(await db.bookSection.count({ where: { book: { number: book }, unit: 2 } })).toBe(0);
  });
  it("one empty page among good ones is fine", async () => {
    const book = nextBook();
    const fx = pages([w(8), w(0, "OTHER")], [st()]);
    expect(await P.readOcrPart(who(admin), { number: book, unit: 1, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: fx.f })).toMatchObject({ ok: true, count: 8, warnings: [{ page: 9, kind: "OTHER" }] });
    expect(fx.calls.words).toBe(2);
  });

  it("the sentence report compares the WORD LIST with the red/bold words of the story", async () => {
    const book = nextBook();
    const fx = pages([{ kind: "WORD_LIST", words: [{ word: "arrive" }, { word: "boat" }, { word: "harbor" }, { word: "castle" }, { word: "river" }] }], [st()]);
    await P.readOcrPart(who(admin), { number: book, unit: 1, part: "words", from: 8, to: 8, images: pic(1) }, { fetch: fx.f });
    await P.readOcrPart(who(admin), { number: book, unit: 1, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: fx.f });
    const sec = await db.bookSection.findFirstOrThrow({ where: { book: { number: book }, unit: 1 } });
    const r = await P.createExercise(who(admin), sec.id); if (!r.ok) throw new Error("create");
    const e = (await P.getExerciseAdmin(who(admin), r.id))!;
    expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "His boat was small and old."]);
    expect(e.report).toMatchObject({ source: "OCR", words: 5, picked: 2, sentences: 4, foundWords: 3, missing: ["castle", "river"], markedNotInList: ["seagull"], listNotMarked: ["boat"] });
    expect(e.status).toBe("SELECTING"); // the admin still has to confirm the list before variants and pictures
    expect(await P.makeVariants(who(admin), r.id, {})).toMatchObject({ ok: false, code: "wrongState" });
  });

  it("only the admin can read pages; everybody else is refused before Gemini is asked", async () => {
    const fx = pages([w(6)], [st()]);
    for (const u of [teacher, s1, parent]) expect(await P.readOcrPart(who(u), { number: 70, unit: 1, part: "words", from: 1, to: 1, images: pic() }, { fetch: fx.f })).toMatchObject({ ok: false, code: "forbidden" });
    expect(fx.calls.words + fx.calls.story).toBe(0);
  });

  it("the page range is checked: at most 10 pages, pictures must match the range", async () => {
    const fx = pages([w(6)], [st()]);
    const base = { number: 70, unit: 1, part: "words" as const };
    expect(await P.readOcrPart(who(admin), { ...base, from: 1, to: 11, images: pic(11) }, { fetch: fx.f })).toMatchObject({ ok: false, code: "tooManyPages" });
    expect(await P.readOcrPart(who(admin), { ...base, from: 5, to: 4, images: pic(1) }, { fetch: fx.f })).toMatchObject({ ok: false, code: "badRange" });
    expect(await P.readOcrPart(who(admin), { ...base, from: 1, to: 3, images: pic(2) }, { fetch: fx.f })).toMatchObject({ ok: false, code: "invalid" });
    expect(await P.readOcrPart(who(admin), { ...base, number: 0, from: 1, to: 1, images: pic(1) }, { fetch: fx.f })).toMatchObject({ ok: false, code: "invalid" });
    expect(await P.readOcrPart(who(admin), { ...base, unit: 100, from: 1, to: 1, images: pic(1) }, { fetch: fx.f })).toMatchObject({ ok: false, code: "invalid" });
    expect(fx.calls.words).toBe(0);
    const ten = pages([w(6)], [st()]);
    expect(await P.readOcrPart(who(admin), { ...base, from: 1, to: 10, images: pic(10) }, { fetch: ten.f })).toMatchObject({ ok: true }); // 10 is allowed
    expect(ten.calls.words).toBe(10);
  });

  it("a broken answer for a page is asked again (3 calls) and then reported; nothing is saved", async () => {
    const book = nextBook();
    const bad = pages([w(6)], [() => gem("this is not json")]);
    expect(await P.readOcrPart(who(admin), { number: book, unit: 2, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: bad.f })).toMatchObject({ ok: false, code: "failed" });
    expect(bad.calls.story).toBe(3);
    expect(bad.bodies[1]!.text).toContain("refused"); // the second try says what was wrong
    expect(await db.bookSection.count({ where: { book: { number: book } } })).toBe(0);
    const f = pages([w(6)], [{ kind: "STORY" }, st()]); // the first answer has no sentence list
    expect(await P.readOcrPart(who(admin), { number: book, unit: 2, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: f.f })).toMatchObject({ ok: true });
    expect(f.calls.story).toBe(2);
  });

  it("an empty quota is a clear 'quota' error and 'try again' works later; a missing key is 'noKey'", async () => {
    const book = nextBook();
    const q = pages([() => new Response("{}", { status: 429 })], [st()]);
    expect(await P.readOcrPart(who(admin), { number: book, unit: 3, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: q.f })).toMatchObject({ ok: false, code: "quota" });
    expect(q.calls.words).toBe(4); // two tries on the main model and two on the fallback model; the second page is never asked
    expect(await P.readOcrPart(who(admin), { number: book, unit: 3, part: "words", from: 8, to: 9, images: pic(2) }, { fetch: pages([w(6)], [st()]).f })).toMatchObject({ ok: true, count: 6 });
    const key = process.env.GEMINI_API_KEY; delete process.env.GEMINI_API_KEY;
    try { expect(await P.readOcrPart(who(admin), { number: book, unit: 3, part: "story", from: 12, to: 12, images: pic(1) }, { fetch: pages([], [st()]).f })).toMatchObject({ ok: false, code: "noKey" }); } finally { process.env.GEMINI_API_KEY = key; }
    expect(await db.auditLog.count({ where: { action: "picture.ocr.fail" } })).toBeGreaterThanOrEqual(3);
  });

  it("reading a part again replaces it (the 'try again' path)", async () => {
    const book = nextBook();
    const run = (n: number) => P.readOcrPart(who(admin), { number: book, unit: 4, part: "words", from: 8, to: 8, images: pic(1) }, { fetch: pages([w(n)], [st()]).f });
    await run(9); await run(6);
    expect(await db.bookWord.count({ where: { section: { book: { number: book } } } })).toBe(6);
  });

  it("a text PDF still takes the old way and OCR does not touch it", async () => {
    const r = await Pdf.extractPdfPages(fx("book.pdf"));
    expect(r.ok).toBe(true); if (!r.ok) return;
    const sec = await db.bookSection.findFirstOrThrow({ where: { id: sectionId }, include: { words: true } });
    expect(sec).toMatchObject({ source: "TEXT", storyMarks: "" }); expect(sec.words).toHaveLength(4);
    const c = await P.createExercise(who(admin), sectionId); if (!c.ok) throw new Error("create");
    const e = (await P.getExerciseAdmin(who(admin), c.id))!;
    expect(e.report.source).toBeUndefined(); expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "His boat was small.", "Two boats were already there."]);
  });
});

describe("book from one DOCX file (units, WORD LIST table, bold words)", () => {
  let book = 60;
  const nb = () => ++book;
  const upload = async (units: Parameters<typeof buildDocx>[0], number: number, who_ = admin, extra = "") => P.importDocx(who(who_), { number, title: "Docx book", fileName: "b.docx", buffer: await buildDocx(units, extra) });

  it("30 units come in at once; every unit has its words (word, transcription, part of speech) and its story with the bold marks; a report says what was found", async () => {
    const n = nb();
    const r = await upload(Array.from({ length: 30 }, (_, i) => sampleUnit(i + 1)), n);
    if (!r.ok) throw new Error(r.code);
    expect(r.report).toMatchObject({ number: n, totalWords: 180, totalSentences: 150, problems: 0, missingUnits: [] });
    expect(r.report.units).toHaveLength(30);
    expect(r.report.units[0]).toMatchObject({ unit: 1, words: 6, sentences: 5, boldWords: 6, hasStory: true, title: "A Day at the Harbor", saved: true, replaced: false, issues: [] });
    const secs = await db.bookSection.findMany({ where: { book: { number: n } }, include: { words: { orderBy: { order: "asc" } } }, orderBy: { unit: "asc" } });
    expect(secs).toHaveLength(30);
    expect(secs[2]).toMatchObject({ unit: 3, source: "DOCX", storyTitle: "A Day at the Harbor", warnings: "" });
    expect(secs[2]!.words[0]).toMatchObject({ word: "arrive", phonetic: "[ə-ráyv]", pos: "v." });
    expect(secs[2]!.storyText).not.toContain("A Day at the Harbor");
    const marks = JSON.parse(secs[2]!.storyMarks) as { text: string; bold: string[] }[];
    expect(marks[0]).toEqual({ text: "Tom arrived at the harbor early.", bold: ["arrived", "harbor"] });
    expect(await db.pictureBook.findFirstOrThrow({ where: { number: n } })).toMatchObject({ title: "Docx book", pages: 0, sizeBytes: 0 });
    expect(await db.auditLog.count({ where: { action: "picture.docx.import", entityId: secs[0]!.bookId } })).toBe(1);
  });

  it("the real layout (heading table UNIT | 1 | | WORD LIST, entries in one cell, Track tables) imports and an exercise can be made from it", async () => {
    const n = nb();
    const r = await P.importDocx(who(admin), { number: n, title: "Real layout", buffer: await realBook([1, 2, 3]) });
    if (!r.ok) throw new Error(r.code);
    expect(r.report).toMatchObject({ totalWords: 60, problems: 0, missingUnits: [] });
    expect(r.report.units.map((u) => [u.unit, u.words, u.sentences, u.title])).toEqual([[1, 20, 5, "A Day at the Harbor"], [2, 20, 5, "A Day at the Harbor"], [3, 20, 5, "A Day at the Harbor"]]);
    const sec = await db.bookSection.findFirstOrThrow({ where: { book: { number: n }, unit: 2 }, include: { words: { orderBy: { order: "asc" } } } });
    expect(sec.words[0]).toMatchObject({ word: "arrive", phonetic: "[ə-ráyv]", pos: "v." });
    const c = await P.createExercise(who(admin), sec.id); if (!c.ok) throw new Error(c.code);
    const e = (await P.getExerciseAdmin(who(admin), c.id))!;
    expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "His boat was small and old.", "The castle was quiet and Tom walked quickly home."]);
    expect(e.report.source).toBe("DOCX");
  });

  it("the file itself is not kept anywhere: nothing on disk, nothing in the database but the text", async () => {
    const n = nb();
    const buf = await buildDocx([sampleUnit(1)]);
    const before = fs.existsSync(storageDir) ? fs.readdirSync(storageDir).sort().join() : "";
    const r = await P.importDocx(who(admin), { number: n, buffer: buf, fileName: "secret-name.docx" });
    if (!r.ok) throw new Error(r.code);
    expect(fs.existsSync(storageDir) ? fs.readdirSync(storageDir).sort().join() : "").toBe(before);
    const dump = JSON.stringify(await db.bookSection.findMany({ where: { book: { number: n } } })) + JSON.stringify(await db.pictureBook.findMany({ where: { number: n } })) + JSON.stringify(await db.auditLog.findMany({ where: { action: { startsWith: "picture.docx" } } }));
    expect(dump).not.toContain("UEsDB"); // a zip file in base64
    expect(dump).not.toContain("secret-name");
  });

  it("shortcomings are reported with the unit they are in: no words, few words, no story, no bold, a missing and a repeated unit", async () => {
    const n = nb();
    const r = await upload([sampleUnit(1), sampleUnit(2, { words: undefined }), sampleUnit(4, { words: [["boat", "[bówt]", "n.", "x", "y"]] }), sampleUnit(5, { title: null, paras: [] }), sampleUnit(6, { paras: ["Tom came to the harbor early. His boat was old."] }), sampleUnit(6)], n);
    if (!r.ok) throw new Error(r.code);
    const codes = (u: number, i = 0) => r.report.units.filter((x) => x.unit === u)[i]!.issues.map((x) => x.code);
    expect(r.report.missingUnits).toEqual([3]);
    expect(codes(2)).toEqual(["noWords"]); expect(codes(4)).toEqual(["fewWords"]); expect(codes(5)).toEqual(["noStory"]); expect(codes(6)).toEqual(["noBold"]); expect(codes(6, 1)).toEqual(["duplicate"]);
    expect(r.report.problems).toBe(6); // units 2, 4, 5, 6 (no bold), 6 again (repeated) and the missing unit 3
  });

  it("a second upload of the same book number updates its units (and keeps the exercises already made)", async () => {
    const n = nb();
    const a = await upload([sampleUnit(1), sampleUnit(2)], n); if (!a.ok) throw new Error(a.code);
    const sec = await db.bookSection.findFirstOrThrow({ where: { book: { number: n }, unit: 1 } });
    const c = await P.createExercise(who(admin), sec.id); if (!c.ok) throw new Error(c.code);
    const b = await upload([sampleUnit(1, { paras: ["Tom **arrived** at the **harbor** early. A new story was told."] })], n); if (!b.ok) throw new Error(b.code);
    expect(b.report.units[0]).toMatchObject({ unit: 1, replaced: true, saved: true });
    expect(await db.pictureBook.count({ where: { number: n } })).toBe(1);
    expect(await db.bookSection.count({ where: { book: { number: n } } })).toBe(2);
    expect(await db.bookWord.count({ where: { sectionId: sec.id } })).toBe(6);
    expect(await db.pictureExercise.count({ where: { sectionId: sec.id } })).toBe(1);
    expect((await db.bookSection.findUniqueOrThrow({ where: { id: sec.id } })).storyText).toContain("A new story was told.");
  });

  it("the exercise takes the sentences with a bold word that is in the WORD LIST; the report shows the difference between the two sources", async () => {
    const n = nb();
    const r = await upload([sampleUnit(1, { paras: ["Tom **arrived** at the **harbor** early. A **seagull** sang a happy song. The boat was **quiet** and very old. He **quickly** left the castle."] })], n);
    if (!r.ok) throw new Error(r.code);
    const sec = await db.bookSection.findFirstOrThrow({ where: { book: { number: n }, unit: 1 } });
    const c = await P.createExercise(who(admin), sec.id); if (!c.ok) throw new Error(c.code);
    const e = (await P.getExerciseAdmin(who(admin), c.id))!;
    expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "The boat was quiet and very old.", "He quickly left the castle."]);
    expect(e.report).toMatchObject({ source: "DOCX", words: 6, sentences: 4, picked: 3, markedNotInList: ["seagull"], listNotMarked: ["boat", "castle"], boldMissing: false });
    expect(e.report.missing).toEqual(["boat", "castle"]); // in the list, but no sentence with that word in bold
  });

  it("only an admin can import; a teacher and a student cannot; bad files and numbers are refused", async () => {
    const n = nb();
    for (const u of [teacher, s1]) expect(await upload([sampleUnit(1)], n, u)).toMatchObject({ ok: false, code: "forbidden" });
    expect(await db.pictureBook.count({ where: { number: n } })).toBe(0);
    expect(await P.importDocx(who(admin), { number: n, buffer: Buffer.from("not a docx at all") })).toMatchObject({ ok: false, code: "notDocx" });
    const noUnits = await P.importDocx(who(admin), { number: n, buffer: await buildDocx([], "<w:p><w:r><w:t>just text</w:t></w:r><w:r><w:t> more</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Lesson</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>1</w:t></w:r></w:p></w:tc></w:tr></w:tbl>") });
    expect(noUnits).toMatchObject({ ok: false, code: "noUnits" });
    expect(!noUnits.ok && noUnits.message).toBe("¶ just text more\n▦ Lesson | 1"); // what the file holds first: the admin sees where it differs
    expect(await P.importDocx(who(admin), { number: 0, buffer: await buildDocx([sampleUnit(1)]) })).toMatchObject({ ok: false, code: "invalid" });
    expect(await P.importDocx(who(admin), { number: 100, buffer: await buildDocx([sampleUnit(1)]) })).toMatchObject({ ok: false, code: "invalid" });
    expect(await P.importDocx(who(admin), { number: n, buffer: Buffer.alloc(10 * 1024 * 1024 + 1, 1) })).toMatchObject({ ok: false, code: "tooLarge" });
    expect(await db.pictureBook.count({ where: { number: n } })).toBe(0); // nothing half done
  });

  it("the student side never gets the book text (the story, the WORD LIST and the bold marks stay with the admin)", async () => {
    const n = nb();
    const r = await upload([sampleUnit(1)], n); if (!r.ok) throw new Error(r.code);
    const sec = await db.bookSection.findFirstOrThrow({ where: { book: { number: n }, unit: 1 } });
    expect(await P.getExerciseAdmin(who(s1), sec.id)).toBeNull();
    expect(await P.listBooks(who(s1))).toBeNull();
  });
});

describe("scanned book (Tesseract text from the browser, cut by rules)", () => {
  const WORDS = `--- page 8 ---
WORD LIST
1. arrive [ə-ráyv] v. to get to a place
   They will arrive at noon.
2. boat [bówt] n. a small ship
3. harbor [hár-bər] n. a safe place for ships

--- page 9 ---
4. castle [kás-əl] n. a large old building
5. quiet [kwáy-ət] adj. making little noise
   It was a quiet day.`;
  const STORY = `--- page 12 ---
A Day at the Harbor

Tom arrived at the harbor early. His boat was small and old.
A seagull sang a happy song. The castle was quiet.`;
  let book = 80;
  const nb = () => ++book;

  it("only text is saved: words by rules (examples dropped), the story title kept apart; then an exercise is made from it", async () => {
    const n = nb();
    const w = await P.readScanPart(who(admin), { number: n, title: "Scanned", unit: 1, part: "words", from: 8, to: 9, text: WORDS });
    expect(w).toMatchObject({ ok: true, count: 5, low: false });
    const s = await P.readScanPart(who(admin), { number: n, unit: 1, part: "story", from: 12, to: 12, text: STORY });
    expect(s).toMatchObject({ ok: true, count: 4, title: "A Day at the Harbor" });
    const sec = await db.bookSection.findFirstOrThrow({ where: { unit: 1, book: { number: n } }, include: { words: { orderBy: { order: "asc" } } } });
    expect(sec).toMatchObject({ source: "TESSERACT", wordPages: "8-9", storyPages: "12", storyTitle: "A Day at the Harbor", warnings: "" });
    expect(sec.words.map((x) => x.word)).toEqual(["arrive", "boat", "harbor", "castle", "quiet"]);
    expect(sec.words[0]).toMatchObject({ phonetic: "[ə-ráyv]", pos: "v." });
    expect(sec.storyText).not.toContain("A Day at the Harbor"); expect(sec.rawWords).toBe(WORDS); expect(sec.rawStory).toBe(STORY);
    const c = await P.createExercise(who(admin), sec.id); if (!c.ok) throw new Error("create");
    const e = (await P.getExerciseAdmin(who(admin), c.id))!;
    expect(e.items.map((i) => i.sentence)).toEqual(["Tom arrived at the harbor early.", "His boat was small and old.", "The castle was quiet."]);
    expect(await db.auditLog.count({ where: { action: { startsWith: "picture.scan" }, entityId: sec.id } })).toBe(2);
  });

  it("the raw text can be seen by the admin only, corrected and cut again", async () => {
    const n = nb();
    const w = await P.readScanPart(who(admin), { number: n, unit: 2, part: "words", from: 8, to: 9, text: WORDS.replace("harbor [hár-bər]", "harbor hár-bər") });
    if (!w.ok) throw new Error("scan");
    expect(w.count).toBe(4); // the line with a damaged transcription is not a word
    expect(await P.getScanText(who(teacher), w.sectionId)).toBeNull(); expect(await P.getScanText(who(s1), w.sectionId)).toBeNull();
    const seen = (await P.getScanText(who(admin), w.sectionId))!;
    expect(seen.rawWords).toContain("harbor hár-bər"); expect(seen.words).toHaveLength(4);
    expect(await P.reparseScan(who(teacher), w.sectionId, "words", "x")).toMatchObject({ ok: false, code: "forbidden" });
    const fixed = await P.reparseScan(who(admin), w.sectionId, "words", seen.rawWords.replace("harbor hár-bər", "harbor [hár-bər]"));
    expect(fixed).toMatchObject({ ok: true, count: 5 });
    expect((await db.bookWord.findMany({ where: { sectionId: w.sectionId } })).map((x) => x.word).sort()).toEqual(["arrive", "boat", "castle", "harbor", "quiet"]);
    const st = await P.reparseScan(who(admin), w.sectionId, "story", "My Title\n\nOne two three. Four five six.");
    expect(st).toMatchObject({ ok: true, count: 2, storyTitle: "My Title" });
    expect(await db.bookSection.findUniqueOrThrow({ where: { id: w.sectionId } })).toMatchObject({ storyText: "One two three. Four five six.", rawStory: "My Title\n\nOne two three. Four five six." });
    expect(await db.auditLog.count({ where: { action: "picture.scan.words.edit", entityId: w.sectionId } })).toBe(1);
  });

  it("too few words are saved but flagged low; an empty page and bad numbers are refused; students and teachers cannot", async () => {
    const n = nb();
    expect(await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 8, text: "1. arrive [ə-ráyv] v. to get" })).toMatchObject({ ok: true, count: 1, low: true });
    expect(await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 8, text: "   \n " })).toMatchObject({ ok: false, code: "ocrEmpty" });
    expect(await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 18, text: "x" })).toMatchObject({ ok: false, code: "tooManyPages" }); // 11 pages
    expect(await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 9, to: 8, text: "x" })).toMatchObject({ ok: false, code: "badRange" });
    expect(await P.readScanPart(who(admin), { number: 0, unit: 1, part: "words", from: 8, to: 8, text: "x" })).toMatchObject({ ok: false, code: "invalid" });
    expect(await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 8, text: "x".repeat(P.MAX_SCAN_TEXT + 1) })).toMatchObject({ ok: false, code: "tooLarge" });
    for (const u of [teacher, s1]) expect(await P.readScanPart(who(u), { number: n, unit: 1, part: "words", from: 8, to: 8, text: WORDS })).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("a unit read another way before starts again (sources never mixed); a retry replaces the earlier result", async () => {
    const n = nb();
    const w1 = await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 9, text: WORDS }); if (!w1.ok) throw new Error("scan");
    await P.readScanPart(who(admin), { number: n, unit: 1, part: "words", from: 8, to: 9, text: WORDS.replace("5. quiet [kwáy-ət] adj. making little noise", "") });
    expect(await db.bookWord.count({ where: { sectionId: w1.sectionId } })).toBe(4);
    await db.bookSection.update({ where: { id: w1.sectionId }, data: { source: "OCR" } });
    const again = await P.readScanPart(who(admin), { number: n, unit: 1, part: "story", from: 12, to: 12, text: STORY }); if (!again.ok) throw new Error("scan");
    expect(await db.bookWord.count({ where: { sectionId: w1.sectionId } })).toBe(0);
    expect(await db.bookSection.findUniqueOrThrow({ where: { id: w1.sectionId } })).toMatchObject({ source: "TESSERACT", rawWords: "", warnings: "noWordList" });
  });
});

describe("Gemini errors are shown with their reason (OCR and variants)", () => {
  const apiErr = (status: number, apiStatus: string, message: string) => () => new Response(JSON.stringify({ error: { code: status, message, status: apiStatus } }), { status });
  const read = (g: () => Response) => P.readOcrPart(who(admin), { number: 60, unit: 1, part: "words", from: 8, to: 9, images: [Buffer.from("a"), Buffer.from("b")] }, { fetch: fakeFetch({ gemini: g }).f });
  it("each reason has its own code and Gemini's own text", async () => {
    expect(await read(apiErr(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key."))).toMatchObject({ ok: false, code: "geminiKey", message: expect.stringContaining("API key not valid") });
    expect(await read(apiErr(404, "NOT_FOUND", "models/nope is not found"))).toMatchObject({ ok: false, code: "geminiModel", message: expect.stringContaining("models/nope is not found") });
    expect(await read(apiErr(413, "", "Request payload size exceeds the limit"))).toMatchObject({ ok: false, code: "geminiTooLarge" });
    expect(await read(apiErr(400, "INVALID_ARGUMENT", "Invalid JSON payload received."))).toMatchObject({ ok: false, code: "geminiBadRequest" });
    expect(await read(apiErr(429, "RESOURCE_EXHAUSTED", "Quota exceeded"))).toMatchObject({ ok: false, code: "quota" });
    expect(await read(apiErr(503, "UNAVAILABLE", "overloaded"))).toMatchObject({ ok: false, code: "geminiServer" });
    const a = await db.auditLog.findFirst({ where: { action: "picture.ocr.fail" }, orderBy: { createdAt: "desc" } });
    expect(a?.metadata).not.toContain("API key not valid"); // the audit trail keeps the reason code only
  });
  it("the variants step shows the reason too, and stores the text for the page", async () => {
    const r = await P.createExercise(who(admin), sectionId); if (!r.ok) throw new Error("create");
    await P.confirmSentences(who(admin), r.id);
    expect(await P.makeVariants(who(admin), r.id, { fetch: fakeFetch({ gemini: apiErr(400, "INVALID_ARGUMENT", "API key not valid.") }).f })).toMatchObject({ ok: false, code: "geminiKey", message: expect.stringContaining("API key not valid") });
    expect((await db.pictureExercise.findUniqueOrThrow({ where: { id: r.id } })).error).toContain("API key not valid");
  });
});
