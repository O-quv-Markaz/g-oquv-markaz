/**
 * Picture story: end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * The outside services (Gemini, Cloudflare) are NOT called: after the real upload and the real sentence selection the
 * variants and pictures are written straight into the database, then the real review page, publishing and the student player are driven.
 * Test data: names with "PicTest", phones +998710030…, e-mails @pictest.invalid; everything is removed at the end. The password is random and never printed.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

const BASE = process.env.BASE || "http://localhost:3000";
const STORAGE = path.resolve(process.env.STORAGE_DIR || path.join(__dirname, "..", "storage"));
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const FX = path.join(__dirname, "..", "src", "lib", "__fixtures__");
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400); return r; };
const RAW = /\bps\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;

async function login(browser, phone, w = 1280) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return { ctx, p };
}
async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: "@pictest.invalid" } }, { fullName: { contains: "PicTest" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const exs = await db.pictureExercise.findMany({ where: { section: { book: { title: { startsWith: "PicTest" } } } }, select: { id: true } });
  for (const e of exs) fs.rmSync(path.join(STORAGE, "ps", e.id), { recursive: true, force: true });
  await db.pictureBook.deleteMany({ where: { title: { startsWith: "PicTest" } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...exs.map((e) => e.id)] } }] } });
  await db.group.deleteMany({ where: { name: { startsWith: "PicTest" } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mk = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871003000${n}`, email: `u${n}@pictest.invalid`, passwordHash: hash, mustChangePassword: false, preferredLocale: "en", onboardingCompletedAt: new Date(), phoneVerifiedAt: new Date() } });
  const admin = await mk(0, "ADMIN", "Admin PicTest"), teacher = await mk(1, "TEACHER", "Teacher PicTest"), s1 = await mk(2, "STUDENT", "Student PicTest"), s2 = await mk(3, "STUDENT", "Other PicTest");
  const g = await db.group.create({ data: { name: "PicTest Group", level: "A1", teacherId: teacher.id, capacity: 10, monthlyFee: 1, startDate: new Date() } });
  await db.enrollment.create({ data: { studentId: s1.id, groupId: g.id } });

  // ---- admin: upload, report, confirm
  const A = await login(browser, admin.phone);
  await go(A.p, "/en/admin/picture-story");
  check("admin page opens, no raw message keys", (await T(A.p, "ps-upload").count()) === 1 && !RAW.test(await A.p.locator("body").innerText()));
  await A.p.setInputFiles('[data-testid="ps-file"]', path.join(FX, "scan.pdf")); await T(A.p, "ps-upload-send").click();
  await A.p.waitForSelector('[data-testid="ps-ocr"]', { timeout: 60000 });
  check("a scanned PDF is not an error: the OCR mode is offered and the picked file is kept", (await T(A.p, "ps-upload-scanned").count()) === 1 && (await T(A.p, "ps-upload-error").count()) === 0 && /scan\.pdf/.test(await T(A.p, "ps-ocr-picked").innerText()));
  check("OCR panel: no raw message keys", !RAW.test(await A.p.locator("body").innerText()));
  // the OCR request is intercepted: we look at what the browser sends and answer like the server would (Gemini is not called here)
  const seen = []; const logs = []; A.p.on("console", (m) => logs.push(m.type() + ": " + m.text().slice(0, 200))); A.p.on("pageerror", (e) => logs.push("pageerror: " + String(e).slice(0, 300))); A.p.on("requestfailed", (r) => logs.push("reqfail: " + r.url().slice(-80)));
  let storyTry = 0;
  await A.p.route("**/api/picture-story/ocr", async (route) => {
    const req = route.request(); const body = req.postDataBuffer() ?? Buffer.alloc(0);
    seen.push({ body, text: body.toString("latin1") });
    const part = /name="part"\r\n\r\n(\w+)/.exec(body.toString("latin1"))?.[1];
    if (part === "story" && ++storyTry === 1) return route.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ ok: false, code: "quota" }) });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, part, count: part === "words" ? 4 : 6, warnings: [], bookId: "x" }) });
  });
  await A.p.check('[data-testid="ps-ocr-gemini"]'); // Tesseract is the default; this part of the test is the Gemini way
  const fill = async (b, u, w, st) => { await A.p.fill('[data-testid="ps-ocr-book"]', b); await A.p.fill('[data-testid="ps-ocr-unit"]', u); await A.p.fill('[data-testid="ps-ocr-words"]', w); await A.p.fill('[data-testid="ps-ocr-story"]', st); };
  await fill("1", "1", "1-2", "2"); await T(A.p, "ps-ocr-go").click(); await A.p.waitForSelector('[data-testid="ps-ocr-error"]');
  check("the two parts must not share a page", /overlap|must not/i.test(await T(A.p, "ps-ocr-error").innerText()));
  await fill("1", "1", "1-9", "9"); await T(A.p, "ps-ocr-go").click(); await A.p.waitForFunction(() => /not in the PDF/i.test(document.querySelector('[data-testid="ps-ocr-error"]')?.textContent ?? ""), null, { timeout: 30000 }).catch(() => {});
  check("a page outside the PDF is refused in the browser", /not in the PDF/i.test(await T(A.p, "ps-ocr-error").innerText()) && seen.length === 0);
  await fill("1", "1", "1", "2-3"); await T(A.p, "ps-ocr-go").click();
  await A.p.waitForSelector('[data-testid="ps-ocr-story-retry"]', { timeout: 60000 }).catch(async () => { console.log("OCRDBG", (await T(A.p, "ps-ocr").innerText()).replace(/\s+/g, " ").slice(0, 600), "seen", seen.length, "LOGS", logs.slice(-6).join(" || ")); });
  await A.p.waitForSelector('[data-testid="ps-ocr-story-retry"]', { timeout: 3000 });
  check("the WORD LIST part is read first and shown as done", (await T(A.p, "ps-ocr-words-state").getAttribute("data-status")) === "done" && /4 words read/.test(await T(A.p, "ps-ocr-words-state").innerText()));
  check("an empty quota shows a clear error and a retry button for that part only", /limit/i.test(await T(A.p, "ps-ocr-story-state").innerText()) && (await T(A.p, "ps-ocr-words-retry").count()) === 0);
  check("each part went in its own request", seen.length === 2 && /name="part"\r\n\r\nwords/.test(seen[0].text) && /name="part"\r\n\r\nstory/.test(seen[1].text));
  const jpegs = (b) => { const out = []; let i = 0; while ((i = b.indexOf(Buffer.from([0xff, 0xd8, 0xff]), i)) >= 0) { out.push(i); i += 3; } return out.length; };
  check("only the chosen pages are sent, as JPEG pictures, never the PDF", jpegs(seen[0].body) >= 1 && (seen[0].text.match(/name="page"/g) ?? []).length === 1 && (seen[1].text.match(/name="page"/g) ?? []).length === 2 && !seen.some((x) => x.text.includes("%PDF")));
  const parts = (b) => { const t = b.toString("latin1"); const m = [...t.matchAll(/filename="[^"]+"\r\nContent-Type: ([^\r]+)\r\n\r\n/g)]; return m.map((x, k) => { const start = x.index + x[0].length; const end = k + 1 < m.length ? t.lastIndexOf("\r\n--", m[k + 1].index) : t.lastIndexOf("\r\n--"); return { type: x[1], buf: b.subarray(start, end) }; }); };
  const first = parts(seen[1].body)[0];
  const meta = await sharp(first.buf).metadata();
  check("a page picture is a JPEG about 1600 px wide", first.type === "image/jpeg" && meta.format === "jpeg" && Math.abs((meta.width ?? 0) - 1600) <= 2, `${first.type} ${meta.format} ${meta.width}`);
  await T(A.p, "ps-ocr-story-retry").click();
  await A.p.waitForFunction(() => document.querySelector('[data-testid="ps-ocr-story-state"]')?.getAttribute("data-status") === "done", null, { timeout: 60000 });
  check("'try again' sends the same pictures again and the story part is done", seen.length === 3 && /6 sentences read/.test(await T(A.p, "ps-ocr-story-state").innerText()));
  await A.p.unroute("**/api/picture-story/ocr");
  await go(A.p, "/en/admin/picture-story");
  await A.p.fill('[data-testid="ps-title"]', "PicTest Book");
  await A.p.setInputFiles('[data-testid="ps-file"]', path.join(FX, "book.pdf")); await T(A.p, "ps-upload-send").click();
  await A.p.waitForSelector('[data-testid="ps-books"]', { timeout: 60000 });
  const book = await db.pictureBook.findFirst({ where: { title: "PicTest Book" }, include: { sections: { include: { words: true }, orderBy: { unit: "asc" } } } });
  check("the book is saved with 2 units and the new words of unit 1", book && book.sections.length === 2 && book.sections[0].words.length === 4);
  await T(A.p, "ps-make-1").click();
  await A.p.waitForURL(/\/admin\/picture-story\/[a-z0-9]+$/, { timeout: 60000 });
  await A.p.waitForSelector('[data-testid="ps-report"]');
  check("report: 4 new words, 3 sentences taken", (await T(A.p, "ps-report-words").innerText()).trim() === "4" && /^3/.test((await T(A.p, "ps-report-picked").innerText()).trim()));
  check("report names the word that was not found", /castle/.test(await T(A.p, "ps-report-missing").innerText()));
  check("sentence page has no raw keys", !RAW.test(await A.p.locator("body").innerText()));
  const exId = A.p.url().split("/").pop();
  await A.p.locator('[data-testid="ps-keep-1"]').uncheck(); await A.p.waitForTimeout(600);
  check("unticking a sentence updates the counter", /2 \/ 20/.test(await T(A.p, "ps-count").innerText()));
  await T(A.p, "ps-confirm").click();
  await A.p.waitForSelector('[data-testid="ps-wizard"][data-status="CONFIRMED"]', { timeout: 30000 });
  check("the list is approved: only now the variants step is open", (await db.pictureItem.count({ where: { exerciseId: exId } })) === 2 && (await T(A.p, "ps-variants").count()) === 1);
  const keysSet = !!process.env.GEMINI_API_KEY;
  if (!keysSet) check("without a Gemini key the page says so and the button is off", (await T(A.p, "ps-nokey").count()) === 1 && (await T(A.p, "ps-variants").isDisabled()));

  // ---- simulate Gemini + Cloudflare: variants and pictures straight into the database
  const items = await db.pictureItem.findMany({ where: { exerciseId: exId }, orderBy: { order: "asc" } });
  const kinds = ["CORRECT", "PLACE", "TIME", "ACTION"];
  for (const it of items) {
    const sceneKey = `ps/${exId}/${it.id}-1.webp`;
    fs.mkdirSync(path.dirname(path.join(STORAGE, sceneKey)), { recursive: true });
    fs.writeFileSync(path.join(STORAGE, sceneKey), await sharp({ create: { width: 96, height: 96, channels: 3, background: "#222" } }).webp().toBuffer());
    await db.pictureItem.update({ where: { id: it.id }, data: { question: "Which picture matches the sentence?", scenePrompt: `big scene ${it.order}`, sceneKey, sceneStatus: "DONE", sceneVersion: 1 } });
    for (let k = 0; k < 4; k++) {
      const o = await db.pictureOption.create({ data: { itemId: it.id, order: k, kind: kinds[k], isCorrect: k === 0, text: `PicTest variant ${it.order}-${k}`, imagePrompt: `scene ${it.order}-${k}`, note: k ? `differs in ${kinds[k].toLowerCase()}` : "" } });
      const key = `ps/${exId}/${o.id}-1.webp`;
      fs.mkdirSync(path.dirname(path.join(STORAGE, key)), { recursive: true });
      fs.writeFileSync(path.join(STORAGE, key), await sharp({ create: { width: 96, height: 96, channels: 3, background: ["#e44", "#4a4", "#44e", "#ea4"][k] } }).webp().toBuffer());
      await db.pictureOption.update({ where: { id: o.id }, data: { imageKey: key, imageStatus: "DONE", imageVersion: 1 } });
    }
  }
  await db.pictureExercise.update({ where: { id: exId }, data: { status: "DRAFT", character: "A boy with a red cap" } });

  await go(A.p, `/en/admin/picture-story/${exId}`);
  check("review page: pictures progress 10/10 (5 pictures per sentence) and 4 variants per sentence", /10\/10/.test(await T(A.p, "ps-progress").innerText()) && (await A.p.locator('[data-testid^="ps-opt-"]').count()) >= 8);
  const firstOpt = (await db.pictureOption.findFirst({ where: { item: { exerciseId: exId }, kind: "PLACE" } }));
  await T(A.p, `ps-edit-${firstOpt.id}`).click(); await A.p.fill('[data-testid="ps-opt-text"]', "PicTest edited text"); await T(A.p, "ps-opt-save").click();
  await A.p.waitForFunction(() => document.body.innerText.includes("PicTest edited text"), null, { timeout: 15000 }).catch(() => console.log("NOTE  the page did not refresh by itself after saving (known flaky router refresh); the saved value is checked in the database"));
  check("a variant text can be edited", (await db.pictureOption.findUnique({ where: { id: firstOpt.id } })).text === "PicTest edited text");
  check("publish is off until a group is chosen", await T(A.p, "ps-publish-go").isDisabled());
  const imgOk = await A.p.request.get(`${BASE}/api/picture-story/image/${firstOpt.id}`);
  check("the admin sees the picture (private, nosniff, webp)", imgOk.status() === 200 && imgOk.headers()["content-type"] === "image/webp" && imgOk.headers()["x-content-type-options"] === "nosniff");
  await T(A.p, `ps-group-${g.id}`).check(); await T(A.p, "ps-publish-go").click();
  await A.p.waitForSelector('[data-testid="ps-wizard"][data-status="PUBLISHED"]', { timeout: 30000 });
  check("published to the chosen group", (await db.pictureExercise.findUnique({ where: { id: exId }, include: { groups: true } })).groups.map((x) => x.groupId).join() === g.id);

  // ---- the right student plays
  const S = await login(browser, s1.phone, 390);
  await go(S.p, "/en/picture-story");
  check("the student sees the exercise in the list", (await S.p.locator(`[data-testid="pp-ex-${exId}"]`).count()) === 1 && !RAW.test(await S.p.locator("body").innerText()));
  await S.p.click(`[data-testid="pp-ex-${exId}"]`); await S.p.waitForSelector('[data-testid="pp-study"]');
  const html = await S.p.content();
  const leak = (html.match(/boathouse|Mr\. Lee|isCorrect|imagePrompt|PicTest variant|Tom looked/) ?? [])[0];
  check("the page never carries the book text, the right answer or the prompts", !leak, leak);
  check("a new word is highlighted in the sentence", (await S.p.locator('[data-testid="pp-sentence"] mark').count()) >= 1);
  check("mobile: no horizontal scroll", await S.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  const heroSrc = await S.p.locator('[data-testid="pp-study"] img').first().getAttribute("src").catch(() => null);
  check("the big picture is the sentence scene, not the right answer's picture", !!heroSrc && heroSrc.includes(`/hero/${items[0].id}`));
  await T(S.p, "pp-next").click(); await S.p.waitForSelector('[data-testid="pp-ask"]');
  check("four picture options", (await S.p.locator('[data-testid^="pp-opt-"]').count()) === 4);
  const order1 = await S.p.locator('[data-testid^="pp-opt-"] img').evaluateAll((l) => l.map((i) => i.getAttribute("src")));
  await S.p.reload({ waitUntil: "networkidle" }); await T(S.p, "pp-next").click(); await S.p.waitForSelector('[data-testid="pp-ask"]');
  const order2 = await S.p.locator('[data-testid^="pp-opt-"] img').evaluateAll((l) => l.map((i) => i.getAttribute("src")));
  check("a reload keeps the same order", JSON.stringify(order1) === JSON.stringify(order2));
  // pick a wrong option: the one whose picture is NOT the correct one (read from the DB only to choose, never from the page)
  const correct0 = await db.pictureOption.findFirst({ where: { itemId: items[0].id, isCorrect: true } });
  const wrongIdx = order2.findIndex((src) => !src.includes(correct0.id));
  await T(S.p, `pp-opt-${wrongIdx}`).click(); await S.p.waitForSelector('[data-testid="pp-feedback"] p');
  check("a wrong answer: instant red mark, the right one in green and a short note", (await S.p.locator('[data-state="wrong"]').count()) === 1 && (await S.p.locator('[data-state="right"]').count()) === 1 && /differs|Wrong/i.test(await T(S.p, "pp-feedback").innerText()));
  check("the green one is the real correct picture", (await S.p.locator('[data-state="right"] img').getAttribute("src")).includes(correct0.id));
  await T(S.p, "pp-continue").click(); await S.p.waitForSelector('[data-testid="pp-study"]', { timeout: 30000 });
  check("next sentence is number 2", /2/.test(await T(S.p, "pp-number").innerText()));
  await T(S.p, "pp-next").click(); await S.p.waitForSelector('[data-testid="pp-ask"]');
  const correct1 = await db.pictureOption.findFirst({ where: { itemId: items[1].id, isCorrect: true } });
  const srcs = await S.p.locator('[data-testid^="pp-opt-"] img').evaluateAll((l) => l.map((i) => i.getAttribute("src")));
  await T(S.p, `pp-opt-${srcs.findIndex((s) => s.includes(correct1.id))}`).click(); await S.p.waitForSelector('[data-state="right"]');
  await T(S.p, "pp-continue").click(); await S.p.waitForSelector('[data-testid="pp-result"]', { timeout: 30000 });
  check("result 1 / 2 is shown and saved", /1 \/ 2/.test(await T(S.p, "pp-score").innerText()) && (await db.pictureAttempt.findFirst({ where: { studentId: s1.id } })).score === 1 && (await db.pictureAnswer.count()) === 2);
  check("the student can fetch their pictures", (await S.p.request.get(`${BASE}/api/picture-story/hero/${items[0].id}`)).status() === 200);

  // ---- everybody else
  const O = await login(browser, s2.phone);
  await go(O.p, "/en/picture-story");
  check("a student of another group sees an empty list", (await O.p.locator('[data-testid="pp-list"]').count()) === 0);
  const other = await O.p.goto(`${BASE}/en/picture-story/${exId}`, { waitUntil: "networkidle" });
  const imgStatus = (await O.p.request.get(`${BASE}/api/picture-story/image/${correct0.id}`)).status();
  check("...and cannot open the exercise or its pictures", (other.status() === 404 || (await O.p.locator('[data-testid="pp-player"]').count()) === 0) && (await O.p.locator('[data-testid="pp-study"]').count()) === 0 && imgStatus === 404, `page ${other.status()} image ${imgStatus}`);
  check("anonymous cannot get a picture", [401, 403].includes((await (await browser.newContext()).request.get(`${BASE}/api/picture-story/image/${correct0.id}`)).status()));
  const Tc = await login(browser, teacher.phone);
  const tr = await Tc.p.goto(`${BASE}/en/admin/picture-story`, { waitUntil: "networkidle" });
  check("a teacher cannot use the admin page", tr.status() === 403 || !/\/admin\/picture-story/.test(Tc.p.url()) || (await T(Tc.p, "ps-upload").count()) === 0);
  check("a student cannot upload a book", (await S.p.request.post(`${BASE}/api/picture-story/books`, { multipart: { file: { name: "b.pdf", mimeType: "application/pdf", buffer: fs.readFileSync(path.join(FX, "book.pdf")) } } })).status() === 403);

  await browser.close(); await cleanup(); await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
