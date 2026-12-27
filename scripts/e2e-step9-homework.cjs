/**
 * Stage 3 (homework): end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * Creates its own users / group ("HW Test", e-mails @hwtest.invalid) with a random throw-away password that is never printed; removes everything at the end.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE || "http://localhost:3000";
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400); return r; };
const missing = async (p, url) => { const r = await go(p, url); const body = await p.locator("body").innerText(); return r.status() === 404 || /404|not found|doesn.?t exist|couldn.?t find/i.test(body); };
const RAW = /\bhw\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)+\b/;
function wav(seconds) {
  const rate = 8000, n = rate * seconds, data = Buffer.alloc(n); for (let i = 0; i < n; i++) data[i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate));
  const h = Buffer.alloc(44); h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
  return Buffer.concat([h, data]);
}
async function login(browser, phone, w = 1280) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return { ctx, p };
}
async function cleanup() {
  const files = await db.submissionAttachment.findMany({ where: { submission: { assignment: { title: { startsWith: "HW Test" } } } }, select: { storageKey: true } });
  const afiles = await db.assignmentAttachment.findMany({ where: { assignment: { title: { startsWith: "HW Test" } } }, select: { storageKey: true } });
  for (const f of [...files, ...afiles]) fs.rmSync(path.join(storageRoot, f.storageKey), { force: true });
  await db.submission.deleteMany({ where: { student: { email: { endsWith: "@hwtest.invalid" } } } });
  await db.assignment.deleteMany({ where: { title: { startsWith: "HW Test" } } });
  await db.xpEvent.deleteMany({ where: { user: { email: { endsWith: "@hwtest.invalid" } } } }).catch(() => {});
  await db.notification.deleteMany({ where: { user: { email: { endsWith: "@hwtest.invalid" } } } }).catch(() => {});
  await db.auditLog.deleteMany({ where: { actor: { email: { endsWith: "@hwtest.invalid" } } } });
  await db.group.deleteMany({ where: { name: { startsWith: "HW Test" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@hwtest.invalid" } } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mkUser = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000800${n}`, email: `u${n}@hwtest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date() } });
  const t1 = await mkUser(0, "TEACHER", "Tolib HWTeacher"), t2 = await mkUser(1, "TEACHER", "Other HWTeacher");
  const A = await mkUser(2, "STUDENT", "Aziza HWStudent"), B = await mkUser(3, "STUDENT", "Bobur HWStudent"), C = await mkUser(4, "STUDENT", "Cholpon HWOutsider");
  const g1 = await db.group.create({ data: { name: "HW Test G1", level: "B1", teacherId: t1.id, capacity: 10, monthlyFee: 100000, startDate: new Date() } });
  const g2 = await db.group.create({ data: { name: "HW Test G2", level: "B1", teacherId: t2.id, capacity: 10, monthlyFee: 100000, startDate: new Date() } });
  for (const [s, g] of [[A, g1], [B, g1], [C, g2]]) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id } });
  const WAV = wav(1);
  const tomorrow = new Date(Date.now() + 86_400_000 + 5 * 3600_000).toISOString().slice(0, 16); // datetime-local value (Tashkent wall time ~ tomorrow)

  // ---- teacher creates a task with a file, saves as a draft
  const T1 = await login(browser, t1.phone);
  let p = T1.p;
  await go(p, "/en/admin/homework");
  check("teacher: list opens with stats", await T(p, "hw-stats").count() === 1);
  await go(p, "/en/admin/homework/new");
  await p.fill('[data-testid="hw-title"]', "HW Test: essay"); await p.fill("#hw-desc", "Write 5 sentences about your day.");
  await p.selectOption('[data-testid="hw-group"]', g1.id); await p.fill('[data-testid="hw-max"]', "20"); await p.fill('[data-testid="hw-due"]', tomorrow);
  await p.locator('[data-testid="hw-file-input"]').setInputFiles({ name: "task.wav", mimeType: "audio/wav", buffer: WAV });
  await T(p, "hw-uploaded").first().waitFor({ timeout: 30000 });
  check("teacher: file uploaded before saving", await T(p, "hw-uploaded").count() === 1);
  await p.click('[data-testid="hw-save"]'); await p.waitForURL(/\/admin\/homework\/(?!new)[a-z0-9]+$/, { timeout: 30000 });
  const asg = await db.assignment.findFirst({ where: { title: "HW Test: essay" }, include: { attachments: true } });
  check("task saved as DRAFT with its file", asg?.status === "DRAFT" && asg.attachments.length === 1);
  await T(p, "hw-publish").waitFor({ timeout: 30000 });
  check("detail page shows publish button", await T(p, "hw-publish").count() === 1);

  // ---- a draft is invisible to students; publish
  const SA = await login(browser, A.phone); const pa = SA.p;
  await go(pa, "/en/homework");
  check("student: draft not in list", (await T(pa, "hw-card").count()) === 0);
  check("student: draft by URL is 404", await missing(pa, `/en/homework/${asg.id}`));
  await p.click('[data-testid="hw-publish"]'); await p.waitForTimeout(1500); await p.reload({ waitUntil: "networkidle" });
  check("published", (await db.assignment.findUnique({ where: { id: asg.id } })).status === "PUBLISHED");
  check("student notified (in-app)", (await db.notification.count({ where: { userId: A.id, type: "HOMEWORK_ASSIGNED" } })) === 1);

  // ---- student side
  await go(pa, "/en/homework");
  check("student: task listed", (await T(pa, "hw-card").count()) === 1);
  const SC = await login(browser, C.phone);
  check("outsider: 404 on the task", await missing(SC.p, `/en/homework/${asg.id}`));
  check("outsider: list empty", (await go(SC.p, "/en/homework"), (await T(SC.p, "hw-card").count()) === 0));
  const aFile = asg.attachments[0];
  check("outsider: cannot download the teacher's file", (await SC.ctx.request.get(`${BASE}/api/homework/file/a/${aFile.id}`)).status() === 404);
  check("anonymous: file is 401", (await (await browser.newContext()).request.get(`${BASE}/api/homework/file/a/${aFile.id}`)).status() === 401);
  const fr = await SA.ctx.request.get(`${BASE}/api/homework/file/a/${aFile.id}`, { headers: { range: "bytes=0-9" } });
  check("student: member downloads task file with Range (206)", fr.status() === 206 && fr.headers()["x-content-type-options"] === "nosniff");

  await go(pa, `/en/homework/${asg.id}`);
  await pa.fill("#hw-text", "My day is busy. I wake up early."); await pa.fill("#hw-link", "javascript:alert(1)");
  await pa.click('[data-testid="hw-submit"]'); await pa.waitForTimeout(1500);
  check("student: bad link refused", (await db.submission.count({ where: { studentId: A.id } })) === 0);
  await pa.fill("#hw-link", "");
  await pa.locator('[data-testid="hw-file-input"]').setInputFiles({ name: "answer.wav", mimeType: "audio/wav", buffer: WAV });
  await T(pa, "hw-uploaded").first().waitFor({ timeout: 30000 });
  await pa.click('[data-testid="hw-submit"]'); await pa.waitForTimeout(2000);
  let sub = await db.submission.findFirst({ where: { studentId: A.id }, include: { attachments: true } });
  check("student: submitted on time with a file", sub?.status === "SUBMITTED" && !sub.isLate && sub.attachments.length === 1 && sub.revisionNo === 1);
  await pa.reload({ waitUntil: "networkidle" });
  check("student: resubmit form still there until graded", await T(pa, "hw-form").count() === 1);
  await pa.fill("#hw-text", "My day is busy. I wake up early. I go to school."); await pa.click('[data-testid="hw-submit"]'); await pa.waitForTimeout(2000);
  sub = await db.submission.findFirst({ where: { studentId: A.id }, include: { attachments: true, revisions: true } });
  check("student: resubmission keeps history (2 revisions, file kept)", sub.revisionNo === 2 && sub.revisions.length === 2 && sub.attachments.filter((f) => !f.removedAt).length === 1);
  const sFile = sub.attachments[0];
  check("student: downloads own file", (await SA.ctx.request.get(`${BASE}/api/homework/file/s/${sFile.id}`)).status() === 200);
  const SB = await login(browser, B.phone);
  check("classmate: cannot read someone else's file", (await SB.ctx.request.get(`${BASE}/api/homework/file/s/${sFile.id}`)).status() === 404);
  check("outsider: cannot read it either", (await SC.ctx.request.get(`${BASE}/api/homework/file/s/${sFile.id}`)).status() === 404);

  // ---- the other teacher has no access, the owner reviews
  const T2 = await login(browser, t2.phone);
  check("other teacher: 404 on the task", await missing(T2.p, `/en/admin/homework/${asg.id}`));
  check("other teacher: 404 on the review", await missing(T2.p, `/en/admin/homework/${asg.id}/review/${A.id}`));
  check("other teacher: cannot download the student's file", (await T2.ctx.request.get(`${BASE}/api/homework/file/s/${sFile.id}`)).status() === 404);
  await go(p, `/en/admin/homework/${asg.id}`);
  check("teacher: queue shows to-review first", (await T(p, "hw-queue-row").first().getAttribute("data-state")) === "TO_REVIEW");
  check("teacher: unreviewed count highlighted", (await p.locator('[data-testid="hw-counts"]').innerText()).includes("1"));
  await go(p, `/en/admin/homework/${asg.id}/review/${A.id}`);
  check("teacher: sees answer and history", (await T(p, "hw-answer").innerText()).includes("go to school") && await T(p, "hw-history").count() === 1);
  await p.fill('[data-testid="hw-score"]', "25"); await p.click('[data-testid="hw-grade-btn"]'); await p.waitForTimeout(1500);
  check("teacher: score above max refused", (await db.submission.findFirst({ where: { studentId: A.id } })).status === "SUBMITTED");
  await p.fill('[data-testid="hw-score"]', "17"); await p.fill('[data-testid="hw-feedback"]', "Good work!"); await p.click('[data-testid="hw-grade-btn"]'); await p.waitForTimeout(2000);
  sub = await db.submission.findFirst({ where: { studentId: A.id } });
  check("teacher: graded 17/20", sub.status === "GRADED" && sub.score === 17 && sub.gradedById === t1.id);
  check("XP awarded once for on-time work", (await db.xpEvent.count({ where: { userId: A.id, source: "HOMEWORK" } })) === 1);
  check("audit: homework.grade logged", (await db.auditLog.count({ where: { action: "homework.grade", actorId: t1.id } })) === 1);
  check("student notified of grade", (await db.notification.count({ where: { userId: A.id, type: "HOMEWORK_GRADED" } })) === 1);
  await go(pa, `/en/homework/${asg.id}`);
  check("student: sees grade and feedback, no form", (await T(pa, "hw-grade").innerText()).includes("17") && (await T(pa, "hw-grade").innerText()).includes("Good work") && await T(pa, "hw-form").count() === 0);
  await go(p, `/en/admin/homework/${asg.id}/review/${A.id}`);
  await p.fill('[data-testid="hw-score"]', "19"); await p.click('[data-testid="hw-grade-btn"]'); await p.waitForTimeout(2000);
  check("regrade: audit regrade, XP still once", (await db.auditLog.count({ where: { action: "homework.regrade" } })) === 1 && (await db.xpEvent.count({ where: { userId: A.id, source: "HOMEWORK" } })) === 1);

  // ---- late handling, closed task
  const late = await db.assignment.create({ data: { title: "HW Test: late", groupId: g1.id, createdById: t1.id, status: "PUBLISHED", dueAt: new Date(Date.now() - 3600_000), allowLate: false, publishedAt: new Date(), searchText: "hw test late" } });
  const lateOk = await db.assignment.create({ data: { title: "HW Test: late ok", groupId: g1.id, createdById: t1.id, status: "PUBLISHED", dueAt: new Date(Date.now() - 3600_000), allowLate: true, publishedAt: new Date(), searchText: "hw test late ok" } });
  await go(pa, `/en/homework/${late.id}`);
  check("student: past deadline without late = blocked message, no form", await T(pa, "hw-blocked").count() === 1 && await T(pa, "hw-form").count() === 0);
  await go(pa, `/en/homework/${lateOk.id}`);
  await pa.fill("#hw-text", "Sorry, late."); await pa.click('[data-testid="hw-submit"]'); await pa.waitForTimeout(2000);
  const ls = await db.submission.findFirst({ where: { assignmentId: lateOk.id, studentId: A.id } });
  check("student: late work accepted and marked LATE", ls?.status === "LATE" && ls.isLate);
  await go(pa, "/en/homework");
  const first = await T(pa, "hw-card").first().innerText();
  check("student: list shows statuses without raw keys", !RAW.test(await pa.locator("body").innerText()) && first.length > 0);

  // ---- mobile layouts: no horizontal overflow
  for (const [who, page, url] of [["student list", pa, "/en/homework"], ["student detail", pa, `/en/homework/${asg.id}`], ["teacher list", p, "/en/admin/homework"], ["teacher detail", p, `/en/admin/homework/${asg.id}`], ["review", p, `/en/admin/homework/${asg.id}/review/${A.id}`]]) {
    await page.setViewportSize({ width: 390, height: 800 }); await go(page, url);
    check(`mobile 390px: ${who} fits`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await page.setViewportSize({ width: 1280, height: 900 });
  }
  // ---- uz and ru render
  for (const l of ["uz", "ru"]) { await go(pa, `/${l}/homework`); check(`${l}: student page has no raw keys`, !RAW.test(await pa.locator("body").innerText())); }

  // ---- upload routes: authorization + the materials route still works
  const raw = (ctx, url, body, name = "x.wav") => ctx.request.post(`${BASE}${url}`, { data: body, headers: { "x-file-name": name, "content-type": "application/octet-stream" } });
  check("student cannot upload as a teacher (scope=assignment)", (await raw(SA.ctx, "/api/homework/upload?scope=assignment", WAV)).status() === 401);
  check("outsider student in a group can upload for submission", (await raw(SC.ctx, "/api/homework/upload?scope=submission", WAV)).status() === 200);
  check("teacher cannot upload as a student (scope=submission)", (await raw(T1.ctx, "/api/homework/upload?scope=submission", WAV)).status() === 401);
  const exe = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]);
  check("exe renamed to .wav is rejected", (await raw(SA.ctx, "/api/homework/upload?scope=submission", exe)).status() >= 400);
  const mat = await raw(T1.ctx, "/api/materials/upload?purpose=file", WAV);
  const mj = await mat.json().catch(() => ({}));
  check("materials upload still works (refactor)", mat.status() === 200 && mj.ok === true && /^m\//.test(mj.key));
  if (mj.key) fs.rmSync(path.join(storageRoot, mj.key), { force: true });
  const hwUp = await (await raw(T1.ctx, "/api/homework/upload?scope=assignment", WAV)).json();
  check("homework key is under h/", hwUp.ok === true && /^h\//.test(hwUp.key));
  if (hwUp.key) fs.rmSync(path.join(storageRoot, hwUp.key), { force: true });

  // ---- profile card + admin
  await go(pa, "/en/profile");
  check("student profile shows homework progress", await T(pa, "hw-progress").count() === 1);

  await browser.close();
  await cleanup();
  await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (problems.length) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); });
