/**
 * Scanned book read by Tesseract in the browser: end-to-end against the PRODUCTION server (pnpm build && pnpm start).
 * A 3-page image-only PDF is made here (page 1-2 a WORD LIST, page 3 a story) and the REAL Tesseract runs in Chromium.
 * The engine files normally come from a CDN; here they are served from node_modules (the test machine may have no CDN access).
 * The language file must be given: TESS_LANG_DIR=<folder with eng.traineddata.gz> (npm package @tesseract.js-data/eng, folder 4.0.0_best_int).
 * Test data: names with "PicTest", phones +998710031…; everything is removed at the end. The password is random and never printed.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");

const BASE = process.env.BASE || "http://localhost:3000";
const LANG = process.env.TESS_LANG_DIR;
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const RAW = /\bps\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function page(lines) {
  let y = 130, out = "";
  for (const [txt, kind] of lines) { out += `<text x="110" y="${y}" font-family="DejaVu Sans" font-size="${kind === 2 ? 56 : 34}" font-weight="${kind ? "bold" : "normal"}">${esc(txt)}</text>`; y += kind === 2 ? 90 : 56; }
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1600"><rect width="100%" height="100%" fill="white"/>${out}</svg>`);
}
const PAGES = [
  [["WORD LIST", 2], ["1. arrive [ə-ráyv] v. to get to a place", 1], ["They will arrive at the station at noon.", 0], ["2. boat [bówt] n. a small ship for water", 1], ["We went out in a boat.", 0], ["3. harbor [hár-bər] n. a place where ships stay", 1], ["The harbor was full of boats.", 0]],
  [["4. castle [kás-əl] n. a large old building", 1], ["5. quiet [kwáy-ət] adj. making little noise", 1], ["It was a quiet night.", 0], ["6. quickly [kwík-lee] adv. in a fast way", 1]],
  [["A Day at the Harbor", 2], ["Tom arrived at the harbor early. His boat was small", 0], ["and old. Mr. Lee waved from the dock.", 0], ["", 0], ["A seagull sang a happy song. The castle was quiet.", 0]],
];
async function makePdf() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "scan-"));
  const files = [];
  for (let i = 0; i < PAGES.length; i++) { const f = path.join(dir, `p${i + 1}.jpg`); await sharp(page(PAGES[i])).jpeg({ quality: 85 }).toFile(f); files.push(f); }
  const out = path.join(dir, "scan.pdf");
  execFileSync("python3", ["-I", "-c", "import sys\nfrom PIL import Image\nim=[Image.open(f).convert('RGB') for f in sys.argv[2:]]\nim[0].save(sys.argv[1],save_all=True,append_images=im[1:])", out, ...files]);
  return out;
}
async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: "@pictest2.invalid" } }, { fullName: { contains: "PicScan" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const secs = await db.bookSection.findMany({ where: { book: { number: 97 } }, select: { id: true } });
  await db.pictureBook.deleteMany({ where: { number: 97 } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...secs.map((s) => s.id)] } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

(async () => {
  if (!LANG || !fs.existsSync(path.join(LANG, "eng.traineddata.gz"))) { console.log("Set TESS_LANG_DIR to the folder that has eng.traineddata.gz"); process.exit(2); }
  const core = path.dirname(require.resolve("tesseract.js-core/package.json", { paths: [path.dirname(require.resolve("tesseract.js/package.json"))] }));
  const worker = path.join(path.dirname(require.resolve("tesseract.js/package.json")), "dist", "worker.min.js");
  await cleanup();
  const pdf = await makePdf();
  const hash = await bcrypt.hash(PW, 10);
  const admin = await db.user.create({ data: { role: "ADMIN", fullName: "Admin PicScan", nameSearch: "admin picscan", phone: "+998710031000", email: "a@pictest2.invalid", passwordHash: hash, mustChangePassword: false, preferredLocale: "en", onboardingCompletedAt: new Date(), phoneVerifiedAt: new Date() } });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  const served = [];
  await ctx.route(/cdn\.jsdelivr\.net|tessdata\.projectnaptha\.com/, async (route) => {
    const u = new URL(route.request().url()), name = path.basename(u.pathname);
    const file = name === "worker.min.js" ? worker : name.endsWith(".traineddata.gz") ? path.join(LANG, name) : path.join(core, name);
    served.push(name);
    if (!fs.existsSync(file)) { await route.fulfill({ status: 404, body: "no" }); return; }
    await route.fulfill({ status: 200, body: fs.readFileSync(file), headers: { "access-control-allow-origin": "*", "content-type": name.endsWith(".js") ? "text/javascript" : name.endsWith(".wasm") ? "application/wasm" : "application/octet-stream" } });
  });
  const seenPosts = [];
  p.on("request", (r) => { if (r.url().includes("/api/picture-story/ocr")) seenPosts.push({ type: r.postData() ? "" : "", len: (r.postData() ?? "").length, ct: r.headers()["content-type"] ?? "" }); });
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", admin.phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  await p.goto(`${BASE}/en/admin/picture-story`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400);
  await p.setInputFiles('[data-testid="ps-file"]', pdf); await T(p, "ps-upload-send").click();
  await p.waitForSelector('[data-testid="ps-ocr"]', { timeout: 60000 });
  check("a scanned PDF offers the OCR panel; Tesseract is the default (Gemini box is not ticked)", !(await T(p, "ps-ocr-gemini").isChecked()));
  check("no raw message keys", !RAW.test(await p.locator("body").innerText()));
  await p.fill('[data-testid="ps-ocr-book"]', "97"); await p.fill('[data-testid="ps-ocr-unit"]', "1"); await p.fill('[data-testid="ps-ocr-title"]', "PicScan Book");
  await p.fill('[data-testid="ps-ocr-words"]', "1-2"); await p.fill('[data-testid="ps-ocr-story"]', "3");
  const states = new Set();
  p.on("console", () => undefined);
  const watcher = setInterval(async () => { try { const x = await p.locator('[data-testid="ps-ocr-words-state"]').innerText({ timeout: 200 }); states.add(x.replace(/\s+/g, " ")); } catch { /* not there yet */ } }, 150);
  await T(p, "ps-ocr-go").click();
  await p.waitForFunction(() => ["done", "failed"].includes(document.querySelector('[data-testid="ps-ocr-story-state"]')?.getAttribute("data-status") ?? ""), null, { timeout: 280000 });
  clearInterval(watcher);
  const all = [...states].join(" | ");
  check("progress is shown: engine loading and 'page 1/2 / 2/2'", /Loading Tesseract/.test(all) && /Reading page 1\/2/.test(all) && /Reading page 2\/2/.test(all), all.slice(0, 300));
  check("the WORD LIST part is done (6 words) and the story part is done (3 sentences)", (await T(p, "ps-ocr-words-state").getAttribute("data-status")) === "done" && /6 words/.test(await T(p, "ps-ocr-words-state").innerText()) && (await T(p, "ps-ocr-story-state").getAttribute("data-status")) === "done" && /Title: A Day at the Harbor/.test(await T(p, "ps-ocr-story-state").innerText()), await T(p, "ps-ocr-story-state").innerText().catch(() => ""));
  check("only text was sent: no file or picture in the requests", seenPosts.length === 2 && seenPosts.every((r) => !/image|jpeg/.test(r.ct) && r.len < 5000), JSON.stringify(seenPosts));
  const sec = await db.bookSection.findFirst({ where: { book: { number: 97 }, unit: 1 }, include: { words: { orderBy: { order: "asc" } } } });
  check("saved by rules: words with transcription and part of speech, examples not taken", !!sec && sec.source === "TESSERACT" && sec.words.map((w) => w.word).join() === "arrive,boat,harbor,castle,quiet,quickly" && sec.words.every((w) => /^\[.+\]$/.test(w.phonetic) && w.pos), sec ? sec.words.map((w) => w.word).join() : "no section");
  check("the story title is kept apart, the sentences are in the text", !!sec && /Day at the Harbor/i.test(sec.storyTitle) && !/Day at the Harbor/.test(sec.storyText) && /Tom arrived at the harbor early\./.test(sec.storyText), sec ? sec.storyText.slice(0, 120) : "");
  check("the engine files came from the CDN route (worker, core, language) and there was no failure", ["worker.min.js"].every((n) => served.includes(n)) && served.some((n) => n.endsWith(".traineddata.gz")) && served.some((n) => /^tesseract-core/.test(n)), served.join());

  // view the raw text, damage a transcription, correct it, cut again
  await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(500);
  check("'View text' is offered for the scanned unit", (await T(p, "ps-viewtext-1").count()) === 1);
  await T(p, "ps-viewtext-1").click();
  await p.waitForSelector('[data-testid="ps-scan-words"]', { timeout: 30000 });
  const raw = await T(p, "ps-scan-words").inputValue();
  check("the raw text is shown with its page marks", /--- page 1 ---/.test(raw) && /arrive/.test(raw) && /--- page 2 ---/.test(raw));
  const broken = raw.replace(/boat \[[^\]]*\]/, "boat");
  await T(p, "ps-scan-words").fill(broken); await T(p, "ps-scan-words-go").click();
  await p.waitForFunction(() => /Words found: 5/.test(document.querySelector('[data-testid="ps-scan-words-result"]')?.textContent ?? ""), null, { timeout: 30000 });
  check("a damaged line is not taken as a word after cutting again (5 left)", (await db.bookWord.count({ where: { sectionId: sec.id } })) === 5);
  await T(p, "ps-scan-words").fill(broken.replace(/\n2\. boat/, "\n2. boat [bówt] n.").replace(/^2\. boat.*$/m, "2. boat [bowt] n. a ship"));
  await T(p, "ps-scan-words-go").click();
  await p.waitForFunction(() => /Words found: 6/.test(document.querySelector('[data-testid="ps-scan-words-result"]')?.textContent ?? ""), null, { timeout: 30000 });
  check("after the admin corrects the text it is cut again and 6 words come back", (await db.bookWord.count({ where: { sectionId: sec.id } })) === 6 && (await db.bookSection.findUniqueOrThrow({ where: { id: sec.id } })).rawWords.includes("2. boat [bowt] n. a ship"));
  await T(p, "ps-scan-story").fill("My Title\n\nOne two three. Four five six.");
  await T(p, "ps-scan-story-go").click();
  await p.waitForFunction(() => /Sentences found: 2/.test(document.querySelector('[data-testid="ps-scan-story-result"]')?.textContent ?? ""), null, { timeout: 30000 });
  check("the story text can be corrected and cut again too", (await db.bookSection.findUniqueOrThrow({ where: { id: sec.id } })).storyTitle === "My Title");
  await p.keyboard.press("Escape"); await p.waitForTimeout(400);
  // then the exercise can be made from it (the next steps are unchanged)
  await ctx.close(); await browser.close();
  await cleanup(); await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error("E2E crashed:", e && e.message); try { await cleanup(); } catch {} process.exit(1); });
