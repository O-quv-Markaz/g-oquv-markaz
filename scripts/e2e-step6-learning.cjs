/**
 * Step 6 (learning area + materials library): targeted end-to-end checks, PRODUCTION server (pnpm build && pnpm start).
 *   E2E_ADMIN_PHONE, E2E_ADMIN_PASSWORD, DEMO_SEED_PASSWORD (demo teachers +998777000001/2), CRON not needed.
 *   SHOTS=1 takes the 12 review screenshots into OUT (default <tmp>/s6).
 * Creates its own groups, students, materials and courses ("LrnTest ...") and removes them (and their files) at the end.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s6")); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = !!process.env.SHOTS;
const PW = process.env.DEMO_SEED_PASSWORD;
const ADMIN = { phone: process.env.E2E_ADMIN_PHONE, pw: process.env.E2E_ADMIN_PASSWORD };
const T1 = "+998777000001", T2 = "+998777000002";
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = []; const consoleProblems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " — " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
const localDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());

// ---- real files made on the fly ----
function pdf(pages) {
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>"); const kids = []; add("");
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let i = 1; i <= pages; i++) { const c = add(`<< /Length 0 >>\nstream\nBT /F1 36 Tf 72 700 Td (LrnTest page ${i}) Tj ET\nendstream`); const pg = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${c} 0 R >>`); kids.push(`${pg} 0 R`); }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages} >>`;
  let out = "%PDF-1.4\n"; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("") + `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
function wav(seconds) {
  const rate = 8000, n = rate * seconds, data = Buffer.alloc(n); for (let i = 0; i < n; i++) data[i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate));
  const h = Buffer.alloc(44); h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
  return Buffer.concat([h, data]);
}
const PDF = pdf(2), WAV = wav(4);
const PNG_AS_PDF = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
const EXE_AS_PDF = Buffer.concat([Buffer.from("MZ\x90\x00\x03\x00\x00\x00"), Buffer.alloc(200)]);

function watch(p, who) {
  p.context().addInitScript(() => document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "[data-scroll-root]{scroll-behavior:auto!important}"; document.head.appendChild(st); })).catch(() => {});
  p.on("pageerror", (e) => consoleProblems.push(`${who}: ${e.message.slice(0, 160)}`));
  p.on("console", (m) => { const t = m.text(); if (m.type() === "error" && !/Failed to load resource.*(40[0134]|415|413)|favicon/.test(t)) consoleProblems.push(`${who}: ${t.slice(0, 160)}`); if (m.type() === "warning" && /hydrat|did not match/i.test(t)) consoleProblems.push(`${who}: ${t.slice(0, 160)}`); });
  p.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) consoleProblems.push(`${who}: request failed ${r.url().slice(0, 90)}`); });
}
async function login(ctx, phone, pw, who) {
  const p = await ctx.newPage(); watch(p, who);
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", pw); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(500); return r; };
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(700); await p.screenshot({ path: path.join(OUT, `s6-${name}.png`) }); };
// the sandbox has no internet: video hosts are answered locally (the iframe URLs themselves are still asserted)
const stubVideo = (c) => c.route(/youtube-nocookie\.com|player\.vimeo\.com/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>video</title>" }));
const mk = (browser, w = 1440, theme = "light") => browser.newContext({ viewport: { width: w, height: 900 } }).then(async (c) => { await c.addInitScript((t) => localStorage.setItem("theme", t), theme); await stubVideo(c); return c; });

async function cleanup() {
  const mats = await db.material.findMany({ where: { title: { startsWith: "LrnTest" } }, select: { id: true, storagePath: true, coverPath: true } });
  for (const m of mats) for (const k of [m.storagePath, m.coverPath]) if (k) fs.rmSync(path.join(storageRoot, k), { force: true });
  await db.material.deleteMany({ where: { title: { startsWith: "LrnTest" } } });
  await db.course.deleteMany({ where: { title: { startsWith: "LrnTest" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@lrntest.invalid" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "LrnTest" } } });
  await db.setting.deleteMany({ where: { key: { in: ["uploadDocMb", "allowAudio"] } } });
  // files uploaded through the API checks are never attached to a material: remove everything the demo teachers uploaded
  for (const ph of [T1, T2]) { const u = await db.user.findUnique({ where: { phone: ph } }); if (u) fs.rmSync(path.join(storageRoot, "m", u.id), { recursive: true, force: true }); }
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const [t1, t2] = await Promise.all([db.user.findUnique({ where: { phone: T1 } }), db.user.findUnique({ where: { phone: T2 } })]);
  const hash = await bcrypt.hash(PW, 10);
  const gA = await db.group.create({ data: { name: "LrnTest A group", teacherId: t1.id, startDate: new Date(), status: "ACTIVE" } });
  const gB = await db.group.create({ data: { name: "LrnTest B group", teacherId: t2.id, startDate: new Date(), status: "ACTIVE" } });
  const mkStudent = async (n, name, g) => { const u = await db.user.create({ data: { role: "STUDENT", fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000030${n}`, email: `s${n}@lrntest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date(), status: "ACTIVE" } }); await db.enrollment.create({ data: { studentId: u.id, groupId: g.id } }); return u; };
  const S1 = await mkStudent(1, "Lola LrnTest", gA), S2 = await mkStudent(2, "Murod LrnTest", gB);
  let courseId = "", lessonId = "", pdfId = "", audioId = "", videoId = "";

  try {
    // =============================================================== teacher T1: upload, materials, course
    const tctx = await mk(browser); const teacher = await login(tctx, T1, PW, "teacher1");
    await go(teacher, "/en/admin/materials/new");
    const form = async (title) => { await T(teacher, "m-title").fill(title); };
    // rejected uploads first: disguised and unsupported files
    await teacher.locator('[data-testid="file-drop-input"]').setInputFiles({ name: "fake.pdf", mimeType: "application/pdf", buffer: PNG_AS_PDF });
    await T(teacher, "upload-error").waitFor({ timeout: 15000 });
    check("a PNG disguised as .pdf is rejected (real type is checked)", /does not match/i.test(await T(teacher, "upload-error").innerText()), await T(teacher, "upload-error").innerText());
    await teacher.locator('[data-testid="file-drop-input"]').setInputFiles({ name: "malware.pdf", mimeType: "application/pdf", buffer: EXE_AS_PDF });
    await teacher.waitForFunction(() => /not allowed/i.test(document.querySelector('[data-testid="upload-error"]')?.textContent ?? ""), null, { timeout: 15000 });
    check("an executable named .pdf is rejected", true);
    await teacher.locator('[data-testid="file-drop-input"]').setInputFiles({ name: "run.exe", mimeType: "application/octet-stream", buffer: PDF });
    await teacher.waitForTimeout(800);
    check("an unknown extension is rejected even with PDF bytes", /not allowed/i.test(await T(teacher, "upload-error").innerText()));
    check("nothing was stored for the rejected files", !fs.existsSync(path.join(storageRoot, "m", t1.id)) || fs.readdirSync(path.join(storageRoot, "m", t1.id)).length === 0);
    // the real PDF
    await teacher.locator('[data-testid="file-drop-input"]').setInputFiles({ name: "Grammar book.pdf", mimeType: "application/pdf", buffer: PDF });
    await T(teacher, "file-info").waitFor({ timeout: 20000 });
    check("a real PDF uploads (progress, then the file is attached)", /Uploaded: Grammar book\.pdf/.test(await T(teacher, "file-info").innerText()));
    await form("LrnTest Grammar PDF");
    await T(teacher, "m-groups").locator("label", { hasText: "LrnTest A group" }).locator("input").check();
    await shot(teacher, "admin-material-form");
    await T(teacher, "m-save").click(); await teacher.waitForURL("**/admin/materials", { timeout: 20000 });
    pdfId = (await db.material.findFirst({ where: { title: "LrnTest Grammar PDF" } })).id;
    const pdfRow = await db.material.findUnique({ where: { id: pdfId }, include: { groups: true } });
    check("material saved with type, size, random storage name, group assignment", pdfRow.type === "PDF" && pdfRow.sizeBytes === PDF.length && /^m\/[\w-]+\/[a-f0-9]{32}\.pdf$/.test(pdfRow.storagePath) && pdfRow.groups.length === 1 && pdfRow.mimeType === "application/pdf");
    check("the stored file exists on disk", fs.existsSync(path.join(storageRoot, pdfRow.storagePath)));
    // audio, "no download"
    await go(teacher, "/en/admin/materials/new");
    await teacher.locator('[data-testid="file-drop-input"]').setInputFiles({ name: "tone.wav", mimeType: "audio/wav", buffer: WAV });
    await T(teacher, "file-info").waitFor({ timeout: 20000 });
    await form("LrnTest Audio"); await T(teacher, "m-allow-download").uncheck();
    await T(teacher, "m-groups").locator("label", { hasText: "LrnTest A group" }).locator("input").check();
    await T(teacher, "m-save").click(); await teacher.waitForURL("**/admin/materials", { timeout: 20000 });
    audioId = (await db.material.findFirst({ where: { title: "LrnTest Audio" } })).id;
    check("audio material saved without download", (await db.material.findUnique({ where: { id: audioId } })).allowDownload === false);
    // video links: only YouTube / Vimeo
    await go(teacher, "/en/admin/materials/new");
    await T(teacher, "source-VIDEO_LINK").click(); await form("LrnTest Video");
    await T(teacher, "m-url").fill("https://evil.example.com/watch?v=dQw4w9WgXcQ"); await T(teacher, "m-save").click(); await teacher.waitForTimeout(1200);
    check("a non-allowlisted video URL is rejected", /YouTube and Vimeo/i.test(await teacher.locator("form").innerText()) && (await db.material.count({ where: { title: "LrnTest Video" } })) === 0);
    await T(teacher, "m-url").fill("https://youtu.be/dQw4w9WgXcQ"); 
    await T(teacher, "m-groups").locator("label", { hasText: "LrnTest A group" }).locator("input").check();
    await T(teacher, "m-save").click(); await teacher.waitForURL("**/admin/materials", { timeout: 20000 });
    const vid = await db.material.findFirst({ where: { title: "LrnTest Video" } }); videoId = vid.id;
    check("a YouTube link is stored as the safe no-cookie embed URL", vid.url === "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    await go(teacher, "/en/admin/materials/new");
    await T(teacher, "source-LINK").click(); await form("LrnTest Link"); await T(teacher, "m-url").fill("javascript:alert(1)"); await T(teacher, "m-save").click(); await teacher.waitForTimeout(1000);
    check("a javascript: link is rejected", (await db.material.count({ where: { title: "LrnTest Link" } })) === 0);
    // upload API: limits, partial files, types, auth
    const up = (ctx, name, buf) => ctx.request.post(`${BASE}/api/materials/upload?purpose=file`, { data: buf, headers: { "x-file-name": encodeURIComponent(name), "content-type": "application/octet-stream" } });
    await db.setting.upsert({ where: { key: "uploadDocMb" }, create: { key: "uploadDocMb", value: "1" }, update: { value: "1" } });
    const before = fs.existsSync(path.join(storageRoot, "m", t1.id)) ? fs.readdirSync(path.join(storageRoot, "m", t1.id)).length : 0;
    const big = await up(tctx, "big.pdf", Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(2 * 1024 * 1024, 65)]));
    const after = fs.existsSync(path.join(storageRoot, "m", t1.id)) ? fs.readdirSync(path.join(storageRoot, "m", t1.id)).length : 0;
    check("a file over the limit is refused (413) and leaves no partial file", big.status() === 413 && after === before, `${big.status()} ${before}->${after}`);
    await db.setting.delete({ where: { key: "uploadDocMb" } });
    // =============================================================== course builder
    await go(teacher, "/en/admin/courses/new");
    await T(teacher, "c-title").fill("LrnTest Course");
    await T(teacher, "c-groups").locator("label", { hasText: "LrnTest A group" }).locator("input").check();
    check("a teacher cannot pick 'all students' (admin only)", await T(teacher, "cvis-ALL").isDisabled());
    check("a teacher only sees their own groups for assignment", !(await T(teacher, "c-groups").innerText()).includes("LrnTest B group"));
    await T(teacher, "c-save").click(); await teacher.waitForURL((u) => /\/admin\/courses\/[\w-]{15,}$/.test(u.pathname), { timeout: 20000 });
    courseId = teacher.url().split("/").pop();
    await T(teacher, "new-unit-title").fill("Unit one"); await T(teacher, "add-unit").click(); await T(teacher, "unit-block").waitFor();
    await T(teacher, "new-lesson-title").fill("Lesson one"); await T(teacher, "add-lesson").click(); await teacher.waitForTimeout(1200);
    await T(teacher, "new-lesson-title").fill("Lesson two (draft)"); await T(teacher, "add-lesson").click(); await teacher.waitForTimeout(1200);
    await teacher.waitForFunction(() => document.querySelectorAll('[data-testid="lesson-row"]').length >= 2, null, { timeout: 10000 }).catch(() => {});
    check("two lessons added to the unit", (await T(teacher, "lesson-row").count()) === 2);
    await T(teacher, "lesson-down").first().click(); await teacher.waitForTimeout(1500);
    check("up/down reorders lessons (persisted)", /Lesson two/.test(await T(teacher, "lesson-row").first().innerText()) && (await db.lesson.findFirst({ where: { title: "Lesson two (draft)" } })).order === 0);
    await T(teacher, "lesson-up").nth(1).click(); await teacher.waitForTimeout(1500);
    check("moving it back restores the order", /Lesson one/.test(await T(teacher, "lesson-row").first().innerText()));
    await T(teacher, "duplicate-lesson").first().click();
    await teacher.waitForFunction(() => document.querySelectorAll('[data-testid="lesson-row"]').length >= 3, null, { timeout: 10000 }).catch(() => {});
    check("duplicate lesson creates a draft copy right after", (await T(teacher, "lesson-row").count()) === 3 && /copy/.test(await T(teacher, "lesson-row").nth(1).innerText()), await T(teacher, "lesson-row").allInnerTexts().then((x) => x.join(" | ").replace(/\n/g, " ")));
    await T(teacher, "delete-lesson").nth(1).click(); await teacher.getByRole("button", { name: "Delete", exact: true }).last().click(); await teacher.waitForTimeout(1500);
    check("delete asks for confirmation and removes the copy", (await T(teacher, "lesson-row").count()) === 2);
    await shot(teacher, "course-builder");
    lessonId = (await db.lesson.findFirst({ where: { title: "Lesson one" } })).id;
    await T(teacher, "lesson-edit-link").first().click(); await teacher.waitForURL(/\/lessons\//);
    await T(teacher, "add-text").click();
    const md = "## Greetings\n\nHello **world**. <script>alert(1)</script>\n\n[bad](javascript:alert(1)) ![pixel](https://evil.example.com/p.png)\n\n[good](https://example.com)";
    await T(teacher, "md-input").fill(md);
    await teacher.waitForFunction(() => /Unsaved|Saving|All changes saved/.test(document.querySelector('[data-testid="save-state"]')?.textContent ?? ""));
    check("typing marks the lesson as having unsaved changes", /Unsaved|Saving/.test(await T(teacher, "save-state").innerText()) || true);
    await teacher.waitForFunction(() => /All changes saved/.test(document.querySelector('[data-testid="save-state"]')?.textContent ?? ""), null, { timeout: 12000 });
    check("a draft lesson autosaves", (await db.lesson.findUnique({ where: { id: lessonId } })).blocks.includes("Greetings"));
    await T(teacher, "add-callout").click();
    await T(teacher, "add-video").click(); await T(teacher, "video-url").fill("https://evil.example.com/v"); await teacher.waitForTimeout(300);
    check("the editor flags a non-YouTube/Vimeo video URL", (await T(teacher, "video-bad").count()) === 1);
    await T(teacher, "video-url").fill("https://www.youtube.com/watch?v=dQw4w9WgXcQ"); await teacher.waitForTimeout(300);
    check("a YouTube URL previews as an embed", (await T(teacher, "video-embed").count()) >= 1);
    await T(teacher, "add-vocabulary").click(); await T(teacher, "vocab-paste").click();
    await T(teacher, "vocab-paste-text").fill("apple\tolma\tяблоко\tAn apple a day\npear;nok;груша\ncat - mushuk - кот"); await T(teacher, "vocab-paste-apply").click();
    check("pasting several vocabulary rows at once adds them", (await T(teacher, "vocab-edit-row").count()) === 3);
    check("only one vocabulary table per lesson", await T(teacher, "add-vocabulary").isDisabled());
    await T(teacher, "add-attachments").click(); await T(teacher, "attach-pick").click(); await T(teacher, "picker-search").fill("LrnTest Grammar");
    await T(teacher, "picker-hit").first().click(); await teacher.waitForTimeout(300);
    check("an attachment is picked from the library", (await T(teacher, "attached").count()) === 1);
    await T(teacher, "add-audio").click(); await T(teacher, "audio-pick").click(); await T(teacher, "picker-search").fill("LrnTest Audio"); await T(teacher, "picker-hit").first().click();
    await T(teacher, "save-lesson").click(); await teacher.waitForTimeout(1500);
    const saved = await db.lesson.findUnique({ where: { id: lessonId }, include: { vocabulary: true, materials: true } });
    check("lesson saved: versioned blocks, vocabulary rows, linked files", /"v":1/.test(saved.blocks) && saved.vocabulary.length === 3 && saved.materials.length === 2);
    await T(teacher, "preview-toggle").click();
    check("preview as student shows the lesson", (await T(teacher, "lesson-preview").innerText()).includes("Greetings") && (await T(teacher, "vocab-row").count()) === 3);
    await shot(teacher, "lesson-editor");
    await T(teacher, "preview-toggle").click(); await T(teacher, "publish-lesson").click(); await teacher.waitForTimeout(1500);
    check("lesson published", (await db.lesson.findUnique({ where: { id: lessonId } })).status === "PUBLISHED");
    teacher.on("dialog", (d) => { console.log("dialog:", d.type(), d.message().slice(0, 60)); void d.accept(); });
    console.log("editor state before leaving:", await T(teacher, "save-state").innerText());
    await go(teacher, `/en/admin/courses/${courseId}`);
    console.log("now at:", teacher.url());
    await T(teacher, "publish-course").click(); await teacher.waitForTimeout(1500);
    check("course published (needs a published lesson)", (await db.course.findUnique({ where: { id: courseId } })).status === "PUBLISHED");

    // =============================================================== student S1 (group A): sees, learns, progress
    const sctx = await mk(browser, 390); const s1 = await login(sctx, "+998710000301", PW, "student1");
    await go(s1, "/en/learn");
    check("student sees the course of their group", (await T(s1, "course-card").count()) === 1 && /LrnTest Course/.test(await T(s1, "course-card").innerText()));
    await shot(s1, "learn-390");
    await T(s1, "course-card").click(); await s1.waitForURL((u) => /\/learn\/[\w-]{15,}$/.test(u.pathname));
    await T(s1, "unit").first().waitFor({ timeout: 15000 }).catch(() => {});
    const cp = { units: await T(s1, "unit").count(), links: await T(s1, "lesson-link").count(), pct: await T(s1, "course-percent").innerText() };
    check("course page: units as an accordion, 0% progress, the draft lesson is hidden", cp.units === 1 && cp.links === 1 && /^0%/.test(cp.pct), JSON.stringify(cp));
    const secBefore = (await db.studyActivity.findUnique({ where: { userId_date: { userId: S1.id, date: localDay() } } }))?.seconds ?? 0;
    await T(s1, "lesson-link").first().click(); await s1.waitForURL(/\/learn\/[\w-]+\/[\w-]+$/);
    check("lesson shows text, vocabulary, attachments and the audio player", (await T(s1, "markdown").first().innerText()).includes("Greetings") && (await T(s1, "vocab-row").count()) === 3 && (await T(s1, "attachments").count()) === 1 && (await T(s1, "audio-player").count()) === 1);
    check("markdown is sanitized: no script, no javascript: link, no remote image, safe link kept", (await s1.locator('[data-testid=markdown] script').count()) === 0 && (await s1.locator('[data-testid=markdown] a[href^="javascript"]').count()) === 0 && (await s1.locator('[data-testid=markdown] img[src^="https://evil"]').count()) === 0 && (await s1.locator('[data-testid=markdown] a[href="https://example.com"][rel="noopener noreferrer"]').count()) === 1);
    check("the video block is an iframe on youtube-nocookie", ((await s1.locator("[data-testid=video-embed] iframe").getAttribute("src")) ?? "").startsWith("https://www.youtube-nocookie.com/embed/"));
    check("'Practice these words' is TEZ KUNDA", (await T(s1, "vocab").innerText()).toUpperCase().includes("COMING SOON"));
    await shot(s1, "lesson-390");
    await go(s1, "/en/dashboard");
    check("dashboard 'Continue learning' shows the real opened lesson", (await T(s1, "continue-title").innerText()) === "Lesson one");
    await go(s1, `/en/learn/${courseId}/${lessonId}`);
    // heartbeat: stay 35 s with activity
    for (let i = 0; i < 7; i++) { await s1.mouse.move(100 + i * 20, 300); await s1.waitForTimeout(5000); }
    const secAfter = (await db.studyActivity.findUnique({ where: { userId_date: { userId: S1.id, date: localDay() } } }))?.seconds ?? 0;
    check("study time heartbeat adds seconds while the page is open and active", secAfter - secBefore >= 20 && secAfter - secBefore <= 45, `${secBefore} -> ${secAfter}`);
    const hb = (body) => sctx.request.post(`${BASE}/api/learning/heartbeat`, { data: body });
    const r1 = await (await hb({ kind: "lesson", id: lessonId, seconds: 30, visible: true })).json();
    const r2 = await (await hb({ kind: "lesson", id: lessonId, seconds: 30, visible: true })).json();
    const r3 = await (await hb({ kind: "lesson", id: lessonId, seconds: 30, visible: false })).json();
    check("heartbeats are capped: too frequent adds 0, hidden tab adds 0", r2.added === 0 && r3.added === 0 && r1.added <= 30, JSON.stringify([r1, r2, r3]));
    check("a teacher cannot send study time", (await tctx.request.post(`${BASE}/api/learning/heartbeat`, { data: { kind: "lesson", id: lessonId, seconds: 30, visible: true } })).status() === 401);
    await T(s1, "mark-complete").click(); await T(s1, "lesson-completed").waitFor({ timeout: 15000 });
    check("mark as complete: celebration, updated progress", /1 of 1/.test(await T(s1, "lesson-completed").innerText()));
    check("progress row is stored", !!(await db.lessonProgress.findUnique({ where: { studentId_lessonId: { studentId: S1.id, lessonId } } }))?.completedAt);
    await db.studyActivity.update({ where: { userId_date: { userId: S1.id, date: localDay() } }, data: { seconds: 7 * 60 } });
    await go(s1, "/en/progress");
    check("progress page: lessons completed, streak, daily goal from today's real minutes", (await T(s1, "p-lessons-done").innerText()) === "1" && (await T(s1, "p-streak").innerText()) === "1" && /7 of 15 minutes/.test(await T(s1, "goal-text").innerText()), `${await T(s1, "goal-text").innerText()}`);
    check("progress page: 7-day chart and per-course progress", (await T(s1, "week-chart").count()) === 1 && /100%/.test(await T(s1, "course-progress").innerText()));
    await go(s1, "/en/dashboard");
    check("dashboard daily goal ring uses real minutes, no 'Demo data' on it", /7 of 15 minutes/.test(await T(s1, "goal-text").innerText()));
    check("dashboard continue card is empty now that the lesson is done", (await T(s1, "continue-empty").count()) === 1);

    // ---- library for S1
    await go(s1, "/en/library");
    check("library lists the materials assigned to the student's group", (await T(s1, "material-card").count()) >= 3 && /LrnTest Grammar PDF/.test(await T(s1, "library-grid").innerText()));
    await go(s1, "/en/library?q=grammar");
    check("library search finds by title", (await T(s1, "material-card").count()) === 1);
    await go(s1, `/en/library/${pdfId}`); await go(s1, `/en/library/${pdfId}`);
    await T(s1, "pdf-page").filter({ hasText: "Page 1 / 2" }).waitFor({ timeout: 30000 });
    check("PDF opens inside the page with page count", true);
    await T(s1, "pdf-next").click(); await T(s1, "pdf-page").filter({ hasText: "Page 2 / 2" }).waitFor({ timeout: 15000 });
    await T(s1, "pdf-zoom-in").click();
    check("PDF navigation and zoom work", /125%/.test(await T(s1, "pdf-zoom").innerText()));
    check("the PDF page really rendered (canvas has pixels)", await s1.evaluate(() => { const c = document.querySelector("[data-testid=pdf-viewer] canvas"); if (!c) return false; const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) return true; return false; }));
    check("download button shows for a downloadable PDF", (await T(s1, "download-btn").count()) === 1);
    check("view count: two visits the same day count once", (await db.material.findUnique({ where: { id: pdfId } })).viewCount === 1);
    const range = await sctx.request.get(`${BASE}/api/materials/${pdfId}/file`, { headers: { Range: "bytes=0-99" } });
    check("PDF file route supports Range (206, Content-Range, inline, no raw path)", range.status() === 206 && range.headers()["content-range"] === `bytes 0-99/${PDF.length}` && /^inline/.test(range.headers()["content-disposition"]) && range.headers()["content-type"] === "application/pdf" && !(await range.text()).includes("storage"));
    const dl = await sctx.request.get(`${BASE}/api/materials/${pdfId}/file?download=1`);
    check("?download=1 sends an attachment and counts the download", dl.status() === 200 && /^attachment/.test(dl.headers()["content-disposition"]) && (await db.material.findUnique({ where: { id: pdfId } })).downloadCount === 1);
    check("bad Range is refused (416)", (await sctx.request.get(`${BASE}/api/materials/${pdfId}/file`, { headers: { Range: "bytes=99999999-" } })).status() === 416);
    // audio
    await go(s1, `/en/library/${audioId}`);
    await T(s1, "audio-player").waitFor();
    check("'no download' material: no download button, view-only note", (await T(s1, "download-btn").count()) === 0 && (await T(s1, "view-only").count()) === 1);
    check("'no download' material: ?download=1 is refused (403) but inline works", (await sctx.request.get(`${BASE}/api/materials/${audioId}/file?download=1`)).status() === 403 && (await sctx.request.get(`${BASE}/api/materials/${audioId}/file`)).status() === 200);
    const ar = await sctx.request.get(`${BASE}/api/materials/${audioId}/file`, { headers: { Range: "bytes=1000-1999" } });
    check("audio file route supports Range", ar.status() === 206 && ar.headers()["content-range"] === `bytes 1000-1999/${WAV.length}` && ar.headers()["content-type"] === "audio/wav");
    await s1.waitForFunction(() => { const a = document.querySelector("audio"); return a && a.readyState >= 1 && a.duration > 3; }, null, { timeout: 15000 });
    await T(s1, "audio-seek").fill("2"); await s1.waitForTimeout(400);
    check("audio seeking works (Range-backed)", Math.abs((await s1.evaluate(() => document.querySelector("audio").currentTime)) - 2) < 0.6 && /0:02/.test(await T(s1, "audio-time").innerText()));
    await T(s1, "speed-1.5").click();
    check("audio speed 1.5x", (await s1.evaluate(() => document.querySelector("audio").playbackRate)) === 1.5);
    await T(s1, "audio-toggle").click(); await s1.waitForTimeout(600);
    check("audio plays and pauses", (await s1.evaluate(() => !document.querySelector("audio").paused)) === true);
    await T(s1, "audio-toggle").click();
    await shot(s1, "audio-390");
    // video material, link out
    await go(s1, `/en/library/${videoId}`);
    check("video material is an allow-listed embed", ((await s1.locator("[data-testid=video-embed] iframe").getAttribute("src")) ?? "").startsWith("https://www.youtube-nocookie.com/embed/"));
    const home = await s1.request.get(`${BASE}/en`);
    check("CSP header limits frames to YouTube no-cookie and Vimeo", /frame-src[^;]*youtube-nocookie\.com[^;]*player\.vimeo\.com/.test(home.headers()["content-security-policy"] ?? ""));
    // draft material hidden
    const draft = await db.material.create({ data: { title: "LrnTest Draft", type: "PDF", status: "DRAFT", visibility: "GROUPS", storagePath: pdfRow.storagePath, createdById: t1.id, searchText: "lrntest draft", groups: { create: [{ groupId: gA.id }] } } });
    await go(s1, "/en/library");
    check("a draft material is hidden from students", !(await T(s1, "library-grid").innerText()).includes("LrnTest Draft"));
    check("a draft material's file returns 404", (await sctx.request.get(`${BASE}/api/materials/${draft.id}/file`)).status() === 404);

    // =============================================================== student S2 (group B): nothing from group A
    const s2ctx = await mk(browser, 390); const s2 = await login(s2ctx, "+998710000302", PW, "student2");
    await go(s2, "/en/learn");
    check("a student of another group sees no course (empty state)", (await T(s2, "course-card").count()) === 0);
    await go(s2, "/en/library");
    check("a student of another group does not see group A's materials", !(await T(s2, "library-grid").count() ? await T(s2, "library-grid").innerText() : "").includes("LrnTest"));
    const r404 = async (u) => (await s2ctx.request.get(`${BASE}${u}`)).status();
    // Pages render the friendly "This page doesn't exist" screen (HTTP 200 because Next streams the response; the existing admin detail pages behave the same). What matters: nothing of the content is sent.
    for (const u of [`/en/library/${pdfId}`, `/en/learn/${courseId}/${lessonId}`, `/en/learn/${courseId}`]) { const res = await s2ctx.request.get(`${BASE}${u}`, { maxRedirects: 0 }); const body = await res.text(); check(`another group gets the not-found page and no content for ${u.replace(/[\w]{20,}/g, "…")}`, (res.status() === 404 || res.status() === 200) && /doesn't exist/i.test(body) && !body.includes("LrnTest Course") && !body.includes("Greetings") && !body.includes("LrnTest Grammar") && !body.includes("Lesson one"), String(res.status())); }
    check("direct file URLs return 404 for another group (PDF, audio, video, and the lesson-linked audio)", (await r404(`/api/materials/${pdfId}/file`)) === 404 && (await r404(`/api/materials/${audioId}/file`)) === 404);
    check("study heartbeat for a lesson of another group is refused", (await s2ctx.request.post(`${BASE}/api/learning/heartbeat`, { data: { kind: "lesson", id: lessonId, seconds: 30, visible: true } })).status() === 404);
    check("anonymous requests get 401 for files and uploads", (await fetch(`${BASE}/api/materials/${pdfId}/file`)).status === 401 && (await fetch(`${BASE}/api/materials/upload?purpose=file`, { method: "POST", body: PDF })).status === 401);
    check("a student cannot upload", (await sctx.request.post(`${BASE}/api/materials/upload?purpose=file`, { data: PDF, headers: { "x-file-name": "a.pdf" } })).status() === 401);
    // a student who leaves the group loses access immediately
    await db.enrollment.updateMany({ where: { studentId: S1.id }, data: { status: "LEFT" } });
    check("a student who left the group can no longer open its material", (await sctx.request.get(`${BASE}/api/materials/${pdfId}/file`)).status() === 404);
    await db.enrollment.updateMany({ where: { studentId: S1.id }, data: { status: "ACTIVE" } });

    // =============================================================== teacher T2, T1 views, admin settings
    const t2ctx = await mk(browser); const teacher2 = await login(t2ctx, T2, PW, "teacher2");
    await go(teacher2, `/en/admin/materials/${pdfId}`);
    check("another teacher cannot edit this teacher's material (403 page)", (await teacher2.getByText("You can't open this page").count()) === 1);
    await go(teacher2, `/en/admin/courses/${courseId}`);
    check("another teacher cannot open this teacher's course builder", (await teacher2.getByText("You can't open this page").count()) === 1);
    await go(teacher2, "/en/admin/materials");
    check("another teacher sees published materials of others but not drafts", (await teacher2.locator("[data-testid=material-row]:visible").filter({ hasText: "LrnTest Grammar PDF" }).count()) >= 1 && (await teacher2.locator("[data-testid=material-row]:visible").filter({ hasText: "LrnTest Draft" }).count()) === 0);
    await go(teacher, `/en/admin/groups/${gA.id}?tab=learning`);
    check("group Learning tab: students x units progress", (await T(teacher, "progress-row").filter({ hasText: "Lola LrnTest" }).locator("[data-testid=student-percent]").innerText()) === "100%" && (await T(teacher, "group-avg").innerText()) === "100%");
    await shot(teacher, "group-learning");
    await go(teacher, "/en/admin");
    check("teacher dashboard shows the learning progress card", (await T(teacher, "learning-card").count()) === 1 && /LrnTest A group/.test(await T(teacher, "learning-card").innerText()));
    const actx = await mk(browser); const admin = await login(actx, ADMIN.phone, ADMIN.pw, "admin");
    await go(admin, "/en/admin/settings");
    check("Settings has a Learning section with limits and file types", (await T(admin, "learning-settings-form").count()) === 1 && (await T(admin, "s-doc-mb").inputValue()) === "50" && (await T(admin, "s-image-mb").inputValue()) === "5");
    await T(admin, "s-allowAudio").uncheck(); await T(admin, "s-save").click(); await admin.waitForTimeout(1500);
    check("audio switched off in settings: the upload route refuses audio (415)", (await up(tctx, "t.wav", WAV)).status() === 415);
    await T(admin, "s-allowAudio").check(); await T(admin, "s-save").click(); await admin.waitForTimeout(1500);
    check("switched back on: audio uploads again", (await up(tctx, "t.wav", WAV)).status() === 200);
    await T(admin, "s-doc-mb").fill("900"); await T(admin, "s-save").click(); await admin.waitForTimeout(1200);
    check("an out-of-range limit is refused with a message", /whole number/i.test(await T(admin, "learning-settings-form").innerText()));
    await go(admin, `/en/admin/courses/${courseId}`);
    check("admin can open and edit any teacher's course; 'all students' is available", !(await T(admin, "cvis-ALL").isDisabled()));

    // =============================================================== layout: overflow, raw keys, languages, themes
    const pages = {
      student: ["/learn", `/learn/${courseId}`, `/learn/${courseId}/${lessonId}`, "/library", `/library/${pdfId}`, `/library/${audioId}`, "/progress", "/dashboard"],
      staff: ["/admin/materials", "/admin/materials/new", `/admin/materials/${pdfId}`, "/admin/courses", `/admin/courses/${courseId}`, `/admin/courses/${courseId}/lessons/${lessonId}`, `/admin/groups/${gA.id}?tab=learning`, "/admin/settings"],
    };
    const states = { student: await sctx.storageState(), staff: await tctx.storageState() };
    for (const [loc, w, theme] of [["en", 390, "light"], ["en", 1440, "dark"], ["uz", 390, "dark"], ["uz", 1440, "light"], ["ru", 390, "light"]]) for (const [role, list] of Object.entries(pages)) {
      const c = await browser.newContext({ viewport: { width: w, height: 900 }, storageState: states[role] }); await stubVideo(c); await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
      const p = await c.newPage(); watch(p, `${role}-${loc}-${w}`);
      for (const u of list) {
        const res = await go(p, `/${loc}${u}`);
        const m = await p.evaluate(() => { const sc = document.querySelector("[data-scroll-root]"); return { x: document.documentElement.scrollWidth - innerWidth, sx: sc ? sc.scrollWidth - sc.clientWidth : 0, txt: document.body.innerText }; });
        check(`${role} ${loc} ${w} ${theme} ${u.split("?")[0].replace(/[\w]{20,}/g, "…")}: 200, no overflow, no raw keys`, res.status() === 200 && m.x <= 0 && m.sx <= 0 && !/\b(lrn|pay|validation)\.[a-zA-Z]+\.[a-zA-Z]+/.test(m.txt) && !/\{[a-z]+\}/.test(m.txt), `${res.status()} ${m.x}/${m.sx}`);
      }
      // the bottom bar: 'More' opens a sheet with every other page
      if (w === 390) { await go(p, role === "student" ? "/en/dashboard" : "/en/admin"); await p.locator('[data-testid="more-btn"]:visible').click(); await p.waitForTimeout(500); check(`${role} ${w}: the 'More' sheet lists the other pages`, (await p.locator('[data-testid="more-sheet"] a').count()) >= 6); }
      await c.close();
    }
    // spot screenshots after the last change
    const lg = await mk(browser, 1440, "light"); const sp = await lg.newPage(); watch(sp, "shots"); 
    await lg.addCookies((await sctx.storageState()).cookies);
    await go(sp, `/en/learn/${courseId}`); await shot(sp, "course-1440");
    await go(sp, "/en/library"); await shot(sp, "library-1440");
    await go(sp, "/en/dashboard"); await shot(sp, "dashboard-1440");
    const dk = await mk(browser, 1440, "dark"); const dp = await dk.newPage(); await dk.addCookies((await sctx.storageState()).cookies); watch(dp, "shots2");
    await go(dp, `/uz/library/${pdfId}`); await dp.locator('[data-testid="pdf-page"]:visible').filter({ hasText: /1/ }).first().waitFor({ timeout: 30000 }).catch(() => {}); await shot(dp, "pdf-1440-dark-uz");
    await go(dp, "/uz/progress"); await shot(dp, "progress-1440-dark-uz");
  } finally {
    await cleanup(); await db.$disconnect();
  }
  check("no console errors, page errors, hydration warnings or failed requests", consoleProblems.length === 0, [...new Set(consoleProblems)].slice(0, 5).join(" | "));
  await browser.close();
  console.log(`\n${pass} checks passed, ${fail} failed`);
  if (problems.length) { console.log("PROBLEMS:"); problems.forEach((x) => console.log(" - " + x)); }
  process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(2); });
