/**
 * DOCX import: end-to-end against the PRODUCTION server (pnpm build && pnpm start).
 * A real .docx (OOXML with a WORD LIST table and bold runs) is made here, uploaded in the admin page, and the report, the saved units
 * and the exercise made from a unit are looked at. No outside service is called.
 * Test data: names with "PicDocx", phone +998710032000, e-mail @picdocx.invalid, book number 96; everything is removed at the end. The password is random and never printed.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const JSZip = require("jszip");

const BASE = process.env.BASE || "http://localhost:3000";
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const RAW = /\b(ps|common)\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const runs = (t) => t.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((x) => x.startsWith("**") ? `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${esc(x.slice(2, -2))}</w:t></w:r>` : `<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`).join("");
const para = (t, style) => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ""}${runs(t)}</w:p>`;
const table = (rows) => `<w:tbl><w:tblPr/><w:tblGrid/>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${para(c)}</w:tc>`).join("")}</w:tr>`).join("")}</w:tbl>`;
const WORDS = [["arrive", "[ə-ráyv]", "v.", "to get to a place", "They will arrive at noon."], ["boat", "[bówt]", "n.", "a small ship", "We went out in a boat."], ["harbor", "[hár-bər]", "n.", "a place for ships", "The harbor was full."], ["castle", "[kás-əl]", "n.", "an old building", "The castle is old."], ["quiet", "[kwáy-ət]", "adj.", "making little noise", "A quiet night."], ["quickly", "[kwík-lee]", "adv.", "in a fast way", "He ran quickly."]];
const unit = (n, words, paras) => para(`UNIT ${n}`, "Heading1") + para("WORD LIST") + table([["Word", "Pronunciation", "Part of speech", "Definition", "Example"], ...words]) + para("A Day at the Harbor", "Title") + paras.map((x) => para(x)).join("");
async function makeDocx() {
  const body = para("4000 Essential English Words") +
    unit(1, WORDS, ["Tom **arrived** at the **harbor** early. A **seagull** sang a happy song.", "The **boat** was **quiet** and very old. He walked **quickly** past the castle."]) +
    unit(2, WORDS.slice(0, 2), ["Tom **arrived** at noon. He saw the **boat**."]) +
    unit(4, WORDS, ["Tom arrived at the harbor early. His boat was old."]);
  const z = new JSZip();
  z.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
  z.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  z.file("word/document.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`);
  z.file("word/styles.xml", `<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style></w:styles>`);
  z.file("word/media/image1.png", crypto.randomBytes(15 * 1024 * 1024)); // pictures make the file bigger than the server limit (10 MB): the browser must clean it first
  z.file("word/fonts/font1.odttf", crypto.randomBytes(1024 * 1024));
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "docx-")), "book.docx");
  fs.writeFileSync(f, await z.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
  return f;
}
async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: "@picdocx.invalid" } }, { fullName: { contains: "PicDocx" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const books = await db.pictureBook.findMany({ where: { number: 96 }, select: { id: true } });
  const secs = await db.bookSection.findMany({ where: { bookId: { in: books.map((b) => b.id) } }, select: { id: true } });
  const exs = await db.pictureExercise.findMany({ where: { sectionId: { in: secs.map((s) => s.id) } }, select: { id: true } });
  await db.pictureBook.deleteMany({ where: { number: 96 } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...books.map((b) => b.id), ...secs.map((s) => s.id), ...exs.map((e) => e.id)] } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

(async () => {
  await cleanup();
  const file = await makeDocx();
  const hash = await bcrypt.hash(PW, 10);
  const admin = await db.user.create({ data: { role: "ADMIN", fullName: "Admin PicDocx", nameSearch: "admin picdocx", phone: "+998710032000", email: "a@picdocx.invalid", passwordHash: hash, mustChangePassword: false, preferredLocale: "en", onboardingCompletedAt: new Date(), phoneVerifiedAt: new Date() } });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", admin.phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  await p.goto(`${BASE}/en/admin/picture-story`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400);
  const order = await p.evaluate(() => [...document.querySelectorAll('[data-testid="ps-docx"],[data-testid="ps-upload"]')].map((e) => e.getAttribute("data-testid")));
  check("the DOCX upload comes first, the PDF upload after it", order[0] === "ps-docx" && order.includes("ps-upload"), order.join());
  check("no raw message keys", !RAW.test(await p.locator("body").innerText()));
  await T(p, "ps-docx-go").click();
  check("no file: a clear message", /file/i.test(await T(p, "ps-docx-error").innerText()));
  // cleaning cannot work on a file that is not a docx: a clear error, and nothing is sent to the server
  const bad = path.join(path.dirname(file), "bad.docx"); fs.writeFileSync(bad, "this is not a zip file");
  let posts = 0; p.on("request", (r) => { if (r.url().includes("/api/picture-story/docx") && r.method() === "POST") posts++; });
  await p.setInputFiles('[data-testid="ps-docx-file"]', bad); await p.fill('[data-testid="ps-docx-book"]', "96");
  await T(p, "ps-docx-go").click(); await p.waitForSelector('[data-testid="ps-docx-error"]');
  check("a file that cannot be cleaned: a clear error and nothing is sent", /Nothing was sent/.test(await T(p, "ps-docx-error").innerText()) && posts === 0);
  await p.fill('[data-testid="ps-docx-book"]', "");
  await p.setInputFiles('[data-testid="ps-docx-file"]', file);
  await T(p, "ps-docx-go").click();
  check("a bad book number is refused", /number/i.test(await T(p, "ps-docx-error").innerText()));
  await p.fill('[data-testid="ps-docx-book"]', "96"); await p.fill('[data-testid="ps-docx-title"]', "PicDocx Book");
  await T(p, "ps-docx-go").click();
  await p.waitForSelector('[data-testid="ps-docx-report"]', { timeout: 60000 });
  const sizes = await T(p, "ps-docx-sizes").innerText();
  check("the user sees the size before and after cleaning (about 16 MB -> a few KB)", /Size: 1[56] MB → \d+ KB \(files removed: 2\)/.test(sizes), sizes);
  check("the original file is named with its size", /book\.docx · 1[56] MB/.test(await T(p, "ps-docx-picked").innerText()));
  const sum = await T(p, "ps-docx-summary").innerText();
  check("the report says how many units, words and sentences", /Units saved: 3, words: 14, story sentences: 8/.test(sum), sum);
  check("the missing unit number (3) is shown", /3/.test(await T(p, "ps-docx-missing").innerText()));
  const row = async (n) => (await T(p, `ps-docx-unit-${n}`).innerText()).replace(/\s+/g, " ");
  const r1 = await row(1), r2 = await row(2), r4 = await row(4);
  check("unit 1: 6 words, a story, bold words, no problems", /^1 6 yes, 4 sentences 6 ?$/.test(r1), r1);
  check("unit 2: the thin WORD LIST is named", /^2 2 /.test(r2) && /only 2 words/.test(r2), r2);
  check("unit 4: the story without bold words is named", /^4 6 /.test(r4) && /no bold words/.test(r4), r4);
  const secs = await db.bookSection.findMany({ where: { book: { number: 96 } }, include: { words: true }, orderBy: { unit: "asc" } });
  check("saved in the database: units 1, 2, 4 with source DOCX", secs.map((s) => s.unit).join() === "1,2,4" && secs.every((s) => s.source === "DOCX") && secs[0].words.length === 6);
  await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(500);
  check("the units are listed after a reload and no text of the file is on the page", (await T(p, "ps-make-1").count()) === 1 && !/Tom arrived at the harbor/.test(await p.locator("body").innerText()));
  await T(p, "ps-make-1").click();
  await p.waitForURL(/\/admin\/picture-story\/[a-z0-9]+$/, { timeout: 60000 });
  await p.waitForSelector('[data-testid="ps-report"]', { timeout: 30000 });
  const rep = await T(p, "ps-report").innerText();
  check("the exercise report shows the two sources compared (bold words not in the list: seagull)", /seagull/.test(rep) && (await T(p, "ps-report-compare").count()) === 1, rep.replace(/\s+/g, " ").slice(0, 400));
  check("sentences with bold words were taken (3 of 4)", (await T(p, "ps-report-picked").innerText()).startsWith("3"), await T(p, "ps-report-picked").innerText());
  check("the exercise page has no raw message keys", !RAW.test(await p.locator("body").innerText()));
  await p.setViewportSize({ width: 390, height: 800 }); await p.goto(`${BASE}/en/admin/picture-story`, { waitUntil: "networkidle" });
  check("phone width: nothing sticks out sideways", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await ctx.close(); await browser.close();
  await cleanup(); await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error("E2E crashed:", e && e.message); try { await cleanup(); } catch {} process.exit(1); });
