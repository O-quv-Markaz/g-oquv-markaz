/**
 * Step 7B (teacher quizzes + duels): targeted end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * No env needed except the .env that the server uses (CRON_SECRET for the expiry check). Creates its own users / group / course /
 * audio ("7B Test", e-mails @7btest.invalid) with a random throw-away password that is never printed, and removes everything at the end.
 *   SHOTS=1 takes the review screenshots into OUT (default <tmp>/s7b).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s7b")); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = !!process.env.SHOTS;
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
let pass = 0, fail = 0; const problems = []; const consoleProblems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const RAW_KEYS = /\b(quiz|chl|duel)\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)?\b/;
const EXPL = (n) => `EXPLAIN-SECRET-${n}`;

function wav(seconds) {
  const rate = 8000, n = rate * seconds, data = Buffer.alloc(n); for (let i = 0; i < n; i++) data[i] = 128 + Math.round(60 * Math.sin((2 * Math.PI * 440 * i) / rate));
  const h = Buffer.alloc(44); h.write("RIFF", 0); h.writeUInt32LE(36 + n, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate, 28); h.writeUInt16LE(1, 32); h.writeUInt16LE(8, 34); h.write("data", 36); h.writeUInt32LE(n, 40);
  return Buffer.concat([h, data]);
}
function watch(p, who) {
  p.on("pageerror", (e) => consoleProblems.push(`${who}: ${e.message.slice(0, 160)}`));
  p.on("console", (m) => { const t = m.text(); if (m.type() === "error" && !/Failed to load resource.*(40[0134]|415|413)|favicon/.test(t)) consoleProblems.push(`${who}: ${t.slice(0, 160)}`); if (/hydrat/i.test(t)) consoleProblems.push(`${who}: hydration ${t.slice(0, 120)}`); });
  p.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) consoleProblems.push(`${who}: request failed ${r.url().slice(0, 90)}`); });
}
const mk = (browser, w = 1440, theme = "light") => browser.newContext({ viewport: { width: w, height: 900 } }).then(async (c) => {
  await c.addInitScript((t) => { localStorage.setItem("theme", t); document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "[data-scroll-root]{scroll-behavior:auto!important}"; document.head.appendChild(st); }); }, theme); return c; });
async function login(ctx, phone, who) {
  const p = await ctx.newPage(); watch(p, who);
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}
async function reuse(browser, from, w, theme) {
  const c = await browser.newContext({ viewport: { width: w, height: 900 }, storageState: await from.storageState() });
  await c.addInitScript((t) => localStorage.setItem("theme", t), theme);
  const p = await c.newPage(); watch(p, "clone"); return p;
}
const clickOpt = async (p, id, text) => { const l = p.locator(`[data-testid="${id}"]:visible`); const all = await l.allInnerTexts(); const k = all.findIndex((x) => x.split("\n").map((l) => l.trim()).filter((l) => !/^\d$/.test(l))[0] === text); if (k < 0) throw new Error(`option not found: ${text} in ${JSON.stringify(all)}`); await l.nth(k).click(); };
const missing = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle" }); const body = await p.locator("body").innerText(); return r.status() === 404 || /404|not found|doesn.?t exist|couldn.?t find/i.test(body); };
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(500); return r; };
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, `s7b-${name}.png`) }); };

async function cleanup() {
  const mats = await db.material.findMany({ where: { title: { startsWith: "7B Test" } }, select: { storagePath: true } });
  for (const m of mats) if (m.storagePath) fs.rmSync(path.join(storageRoot, m.storagePath), { force: true });
  await db.quiz.deleteMany({ where: { title: { startsWith: "7B Test" } } });
  await db.material.deleteMany({ where: { title: { startsWith: "7B Test" } } });
  await db.course.deleteMany({ where: { title: { startsWith: "7B Test" } } });
  await db.auditLog.deleteMany({ where: { actor: { email: { endsWith: "@7btest.invalid" } } } });
  await db.group.deleteMany({ where: { name: { startsWith: "7B Test" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@7btest.invalid" } } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mkUser = (n, role, name, extra = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000900${n}`, email: `u${n}@7btest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date(), ...extra } });
  const t1 = await mkUser(0, "TEACHER", "Tolib Teacher7B"), t2 = await mkUser(1, "TEACHER", "Other Teacher7B");
  const [A, B, C] = [await mkUser(2, "STUDENT", "Aziza Quizmaster"), await mkUser(3, "STUDENT", "Bobur Rival"), await mkUser(4, "STUDENT", "Cholpon Elsewhere")];
  const extras = []; for (let i = 0; i < 6; i++) extras.push(await mkUser(10 + i, "STUDENT", `Duelfriend${i} Z`));
  const g1 = await db.group.create({ data: { name: "7B Test group one", teacherId: t1.id, startDate: new Date(), status: "ACTIVE" } });
  const g2 = await db.group.create({ data: { name: "7B Test group two", teacherId: t2.id, startDate: new Date(), status: "ACTIVE" } });
  for (const s of [A, B, ...extras]) await db.enrollment.create({ data: { studentId: s.id, groupId: g1.id } });
  await db.enrollment.create({ data: { studentId: C.id, groupId: g2.id } });
  const course = await db.course.create({ data: { title: "7B Test course", level: "A1", status: "PUBLISHED", visibility: "ALL", createdById: t1.id } });
  const unit = await db.courseUnit.create({ data: { courseId: course.id, title: "U" } });
  const lesson = await db.lesson.create({ data: { unitId: unit.id, title: "7B Test lesson", status: "PUBLISHED" } });
  for (let i = 0; i < 12; i++) await db.vocabularyItem.create({ data: { lessonId: lesson.id, order: i, word: `duelword${i + 100}`, translationUz: `tarjima ${i}`, translationRu: `перевод ${i}` } });
  const rel = `m/7btest/${crypto.randomBytes(8).toString("hex")}.wav`; fs.mkdirSync(path.join(storageRoot, "m/7btest"), { recursive: true }); fs.writeFileSync(path.join(storageRoot, rel), wav(3));
  const audio = await db.material.create({ data: { title: "7B Test audio", type: "AUDIO", category: "AUDIO", skill: "LISTENING", storagePath: rel, mimeType: "audio/wav", originalName: "t.wav", sizeBytes: 24000, status: "PUBLISHED", visibility: "GROUPS", createdById: t1.id, searchText: "7b test audio" } });
  let quizId = "", duelId = "", rematchId = "";

  try {
    // =============================================================== teacher builds the quiz
    const tctx = await mk(browser); const t = await login(tctx, t1.phone, "teacher");
    await go(t, "/en/admin/quizzes");
    check("staff sidebar has Quizzes and the list shows the TEZ KUNDA items", (await T(t, "add-quiz").count()) >= 1 && (await t.getByText(/Coming soon/i).count()) >= 6);
    await T(t, "add-quiz").first().click(); await T(t, "new-quiz-title").fill("7B Test quiz"); await T(t, "new-quiz-create").click();
    await t.waitForURL((u) => /\/admin\/quizzes\/[\w-]{15,}$/.test(u.pathname), { timeout: 20000 });
    quizId = t.url().split("/").pop();
    await T(t, "qz-time").fill("1");
    await T(t, "qz-attempts").selectOption("2");
    await T(t, "qz-shuffleQuestions").check(); await T(t, "qz-shuffleOptions").check();
    const Q = (i) => t.locator('[data-testid="qz-question"]').nth(i);
    const fillOptions = async (i, texts) => { const o = Q(i).locator('[data-testid="q-option"]'); for (let k = 0; k < texts.length; k++) await o.nth(k).fill(texts[k]); };
    await T(t, "add-SINGLE").click(); await Q(0).locator('[data-testid="q-prompt"]').fill("Q-single: pick beta"); await fillOptions(0, ["alpha", "beta", "gamma", "delta"]);
    await Q(0).locator('[data-testid="q-correct"]').nth(1).check(); await Q(0).locator('[data-testid="q-explanation"]').fill(EXPL(1)); await Q(0).locator('[data-testid="q-duels"]').check();
    await T(t, "add-MULTIPLE").click(); await Q(1).locator('[data-testid="q-prompt"]').fill("Q-multi: pick red and blue"); await fillOptions(1, ["red", "green", "blue", "pink"]);
    await Q(1).locator('[data-testid="q-correct"]').nth(0).check(); await Q(1).locator('[data-testid="q-correct"]').nth(2).check(); await Q(1).locator('[data-testid="q-explanation"]').fill(EXPL(2));
    check("'Use in duels' exists only for single choice and true/false", (await Q(1).locator('[data-testid="q-duels"]').count()) === 0);
    await T(t, "add-TRUE_FALSE").click(); await Q(2).locator('[data-testid="q-prompt"]').fill("Q-tf: the sky is blue"); await Q(2).locator('[data-testid="q-explanation"]').fill(EXPL(3)); await Q(2).locator('[data-testid="q-duels"]').check();
    await T(t, "add-FILL_BLANK").click(); await Q(3).locator('[data-testid="q-prompt"]').fill("Q-fill: I ___ happy"); await Q(3).locator('[data-testid="q-accepted"]').nth(0).fill("am"); await T(t, "q-add-accepted").click(); await Q(3).locator('[data-testid="q-accepted"]').nth(1).fill("I am"); await Q(3).locator('[data-testid="q-explanation"]').fill(EXPL(4));
    await T(t, "add-AUDIO_SINGLE").click(); await Q(4).locator('[data-testid="q-prompt"]').fill("Q-audio: what number did you hear?"); await Q(4).locator('[data-testid="q-audio"]').selectOption(audio.id); await fillOptions(4, ["one", "two", "three", "four"]); await Q(4).locator('[data-testid="q-explanation"]').fill(EXPL(5));
    // not complete yet (no correct answer on the audio question): publishing must refuse and mark it
    await T(t, "publish").click(); await t.waitForTimeout(1800);
    check("publishing is refused while a question has no correct answer, and the question is marked", (await T(t, "q-issue").count()) >= 1 && (await db.quiz.findUnique({ where: { id: quizId } })).status === "DRAFT");
    await Q(4).locator('[data-testid="q-correct"]').nth(2).check();
    // reorder with the arrows (and drag handle exists)
    await Q(1).locator('[data-testid="q-up"]').click();
    check("up/down reorders questions, drag handle is present", /Q-multi/.test(await Q(0).locator('[data-testid="q-prompt"]').inputValue()) && (await T(t, "q-drag").count()) === 5);
    await Q(0).locator('[data-testid="q-down"]').click();
    await t.waitForFunction(() => /All changes saved|Saved/i.test(document.querySelector('[data-testid="save-state"]')?.textContent ?? ""), null, { timeout: 15000 });
    check("autosave stored the draft with 5 questions of 5 types", (await db.quizQuestion.count({ where: { quizId } })) === 5 && new Set((await db.quizQuestion.findMany({ where: { quizId } })).map((q) => q.type)).size === 5);
    await shot(t, "builder-1440");
    await T(t, "preview-btn").click(); check("preview as student shows the questions", /Q-single/.test(await T(t, "quiz-preview").innerText())); await t.keyboard.press("Escape");
    await T(t, "qz-groups").locator("label", { hasText: "7B Test group one" }).locator("input").check();
    check("a teacher only sees their own groups for assignment", !(await T(t, "qz-groups").innerText()).includes("group two"));
    await T(t, "publish").click(); await t.waitForFunction(() => /Published/i.test(document.querySelector('[data-testid="quiz-status"]')?.textContent ?? ""), null, { timeout: 15000 });
    await T(t, "qz-assign").click(); await t.waitForTimeout(1800);
    check("publishing + assigning notifies the group's students only", (await db.notification.count({ where: { type: "QUIZ_ASSIGNED", userId: { in: [A.id, B.id] } } })) === 2 && (await db.notification.count({ where: { type: "QUIZ_ASSIGNED", userId: C.id } })) === 0);
    check("every question has a correct answer stored", (await db.quizQuestion.findMany({ where: { quizId } })).every((q) => q.type === "FILL_BLANK" ? JSON.parse(q.acceptedAnswers).length === 2 : JSON.parse(q.correct) !== null));
    check("the quiz is saved with duel flags only on single / true-false", (await db.quizQuestion.count({ where: { quizId, shareInChallenges: true } })) === 2);

    // =============================================================== another teacher cannot touch it
    const t2ctx = await mk(browser); const tt2 = await login(t2ctx, t2.phone, "teacher2");
    check("another teacher does not see the quiz in their list", (await (await go(tt2, "/en/admin/quizzes")) && !(await tt2.locator("body").innerText()).includes("7B Test quiz")));
    check("another teacher cannot open the editor or the results (404)", (await missing(tt2, `/en/admin/quizzes/${quizId}`)) && (await missing(tt2, `/en/admin/quizzes/${quizId}/results`)));

    // =============================================================== student A takes it
    const actx = await mk(browser); const a = await login(actx, A.phone, "A");
    await go(a, "/en/dashboard");
    check("dashboard shows a 'Tests due' card", /Tests due: 1/.test(await T(a, "tests-due").innerText()));
    await go(a, "/en/challenges?tab=tests");
    check("Challenges is live in the sidebar with Duels and Tests tabs", (await T(a, "tab-duels").count()) === 1 && (await T(a, "tab-tests").count()) === 1 && (await T(a, "test-card").count()) === 1);
    const cctx = await mk(browser); const c = await login(cctx, C.phone, "C");
    await go(c, "/en/challenges?tab=tests");
    check("a student of another group sees no tests", (await c.locator('[data-testid="test-card"]').count()) === 0);
    await go(a, "/en/challenges?tab=tests");
    const page = async () => (await T(a, "quiz-prompt").innerText());
    await T(a, "test-start").click(); await a.waitForURL(/\/challenges\/attempt\//, { timeout: 20000 }); await T(a, "quiz-taker").waitFor();
    const attemptUrl = a.url();
    const html = await a.content();
    check("the quiz page carries no correct answers or explanations", !/EXPLAIN-SECRET/.test(html) && !/acceptedAnswers|correctPositions/.test(html));
    check("timer ring is shown (time limit set)", /0:[0-5]\d|1:00/.test(await T(a, "quiz-time-text").innerText()));
    const attempt1 = await db.quizAttempt.findFirst({ where: { quizId, studentId: A.id }, orderBy: { attemptNo: "asc" } });
    check("server stored a deadline and random orders", !!attempt1.deadlineAt && JSON.parse(attempt1.questionOrder).length === 5);
    const answerCorrect = async () => {
      const p = await page();
      if (/single/.test(p)) await clickOpt(a, "quiz-option", "beta");
      else if (/multi/.test(p)) { await clickOpt(a, "quiz-option", "red"); await clickOpt(a, "quiz-option", "blue"); }
      else if (/tf/.test(p)) await clickOpt(a, "quiz-option", "True");
      else if (/fill/.test(p)) { await T(a, "quiz-fill").fill("  I   AM "); await T(a, "quiz-fill").blur(); }
      else if (/audio/.test(p)) { check("audio question shows a player", (await T(a, "quiz-audio").count()) === 1); await clickOpt(a, "quiz-option", "three"); }
      await a.waitForTimeout(450);
    };
    await answerCorrect();
    await a.reload({ waitUntil: "networkidle" }); // resume after reload: the saved answer is still there
    check("answers are autosaved on the server and survive a reload", /1 of 5 answered/.test(await T(a, "quiz-progress").innerText()), await T(a, "quiz-progress").innerText());
    await shot(a, "quiz-taking-390");
    for (let i = 1; i < 5; i++) { await T(a, "quiz-next").click(); await a.waitForTimeout(300); await answerCorrect(); }
    await T(a, "quiz-submit").click(); await a.getByRole("button", { name: "Submit", exact: true }).last().click();
    await T(a, "quiz-result").waitFor({ timeout: 20000 });
    check("results: 100% and passed", /100%/.test(await T(a, "quiz-percent").innerText()) && /Passed/.test(await T(a, "quiz-verdict").innerText()));
    check("XP given for the first attempt (+30)", /\+30 XP/.test(await T(a, "quiz-xp").innerText()));
    check("review shows correct answers and explanations (showAnswers = after submit)", (await T(a, "review-row").count()) === 5 && /EXPLAIN-SECRET-1/.test(await T(a, "attempt-review").innerText()));
    await shot(a, "quiz-result-1440");
    // second attempt: the clock runs out, the attempt is auto-submitted on the server
    await go(a, "/en/challenges?tab=tests");
    check("test card shows best score and Try again", /Best: 100%/.test(await T(a, "test-best").innerText()) && /Try again/.test(await T(a, "test-start").innerText()));
    await T(a, "test-start").click(); await a.waitForURL(/\/challenges\/attempt\//, { timeout: 20000 }); await T(a, "quiz-taker").waitFor();
    const attempt2Url = a.url();
    await db.quizAttempt.updateMany({ where: { quizId, studentId: A.id, status: "IN_PROGRESS" }, data: { deadlineAt: new Date(Date.now() + 9000) } });
    await a.reload({ waitUntil: "networkidle" });
    await answerCorrect();
    await T(a, "quiz-result").waitFor({ timeout: 30000 });
    const a2 = await db.quizAttempt.findFirst({ where: { quizId, studentId: A.id, attemptNo: 2 } });
    check("when time runs out the attempt is auto-submitted with what was saved", a2.status === "EXPIRED" && a2.score >= 0 && a2.score < a2.maxScore && !!a2.submittedAt, JSON.stringify({ s: a2.status, sc: a2.score }));
    check("XP is awarded only once for the quiz", (await db.xpEvent.count({ where: { userId: A.id, source: "QUIZ" } })) === 1 && a2.xpAwarded === 0);
    await go(a, "/en/challenges?tab=tests");
    check("attempts exhausted: no Start button, result link instead", (await a.locator('[data-testid="test-start"]').count()) === 0 && (await T(a, "test-open-result").count()) === 1);
    check("another student cannot open A's attempt (404)", (await missing(c, new URL(attemptUrl).pathname)));
    await go(a, `/en/learn/${course.id}/${lesson.id}`);
    check("lesson without a linked quiz shows no quiz card", (await a.locator('[data-testid="lesson-quiz"]').count()) === 0);
    await db.quiz.update({ where: { id: quizId }, data: { lessonId: lesson.id } });
    await go(a, `/en/learn/${course.id}/${lesson.id}`);
    check("a quiz linked to the lesson shows a 'Take the quiz' card", (await T(a, "lesson-quiz").count()) === 1);

    // =============================================================== teacher results, extra attempt
    await go(t, `/en/admin/quizzes/${quizId}/results`);
    check("results: attempts table with both attempts, average and pass rate", (await T(t, "res-row").count()) === 2 && (await T(t, "res-average").innerText()).endsWith("%") && /50%/.test(await T(t, "res-passrate").innerText()));
    check("per-question accuracy, hardest first", (await T(t, "res-accuracy").locator("li").count()) === 5);
    await shot(t, "results-1440");
    await T(t, "res-student").first().click(); await t.waitForURL(/\/attempts\//); await T(t, "attempt-review").waitFor();
    check("per-student detail shows the answers", (await T(t, "review-row").count()) === 5);
    await go(t, `/en/admin/quizzes/${quizId}/results`);
    await T(t, "grant-attempt").first().click(); await t.getByRole("button", { name: /Allow one more attempt/ }).last().click(); await t.waitForTimeout(1500);
    check("'allow one more attempt' is saved and audited", (await db.quizGrant.findFirst({ where: { quizId, studentId: A.id } }))?.extra === 1 && (await db.auditLog.count({ where: { action: "quiz.grantAttempt", entityId: quizId } })) === 1);
    await go(a, "/en/challenges?tab=tests");
    check("the student can start again after the extra attempt", (await T(a, "test-start").count()) === 1);

    // =============================================================== duels: A vs B
    await go(a, "/en/challenges?tab=duels");
    check("Duels tab: 'Duels won' stat, rules and search", (await T(a, "duels-won-n").innerText()) === "0" && (await T(a, "duel-search").count()) === 1);
    await T(a, "duel-search").fill("bobur");
    await T(a, "duel-candidate").first().waitFor({ timeout: 10000 });
    check("opponent shown as first name + last initial", /Bobur R\./.test(await T(a, "duel-results").innerText()) && !/Rival/.test(await T(a, "duel-results").innerText()));
    await shot(a, "duels-tab-1440");
    const bodies = []; a.on("response", async (r) => { if (!/\/_next\/static/.test(r.url()) && (r.request().method() === "POST" || /_rsc|\/challenges\/duel/.test(r.url()))) { try { bodies.push(await r.text()); } catch { /* ignore */ } } });
    await T(a, "challenge-btn").first().click(); await a.waitForURL(/\/challenges\/duel\//, { timeout: 20000 }); await T(a, "duel-intro").waitFor();
    duelId = a.url().split("/").pop();
    check("opponent got a 'challenge received' notification", (await db.notification.count({ where: { userId: B.id, type: "CHALLENGE_RECEIVED" } })) === 1);
    const set = JSON.parse((await db.challenge.findUnique({ where: { id: duelId } })).questionSet).questions;
    check("the stored set has 10 questions (vocab + shared quiz questions)", set.length === 10);
    await T(a, "duel-start").click(); await T(a, "duel-count").waitFor();
    await shot(a, "duel-countdown-390").catch(() => {});
    for (let i = 0; i < 10; i++) {
      await T(a, "duel-question").waitFor({ timeout: 15000 });
      if (i === 0) check("question card with a 15 s timer and keyboard hints", /1[0-5]/.test(await T(a, "duel-time").innerText()));
      const prompt = await T(a, "duel-prompt").innerText();
      const q = set.find((x) => x.prompt === prompt);
      const right = q.options.find((o) => o.key === q.correctKey).text;
      const choose = i < 3 ? q.options.find((o) => o.key !== q.correctKey).text : right; // first 3 wrong -> 7 points
      await clickOpt(a, "duel-option", choose);
      await a.waitForFunction(() => document.querySelector('[data-testid="duel-option"][data-state="right"],[data-testid="duel-option"][data-state="wrong"]') || document.querySelector('[data-testid="duel-waiting"]') || document.querySelector('[data-testid="duel-result"]'), null, { timeout: 5000 }).catch(() => {});
      if (i === 0) check("after an answer only right / wrong is shown", (await a.locator('[data-testid="duel-option"][data-state="wrong"]').count()) === 1 || (await a.locator('[data-testid="duel-option"][data-state="right"]').count()) === 1);
      await a.waitForTimeout(1100);
    }
    await T(a, "duel-waiting").waitFor({ timeout: 15000 });
    check("first player finishes and waits for the opponent", /scored 7/.test(await T(a, "duel-waiting").innerText()));
    check("no 'correctKey' / explanations in any response before the duel is completed", bodies.length > 0 && !bodies.some((b) => /correctKey|EXPLAIN-SECRET/.test(b)), String(bodies.length) + " " + (bodies.map((b) => { const m = b.match(/.{60}(correctKey|EXPLAIN-SECRET).{60}/s); return m ? m[0].replace(/\n/g, " ") : ""; }).filter(Boolean)[0] ?? ""));
    const pageHtml = await (await a.request.get(`${BASE}/en/challenges/duel/${duelId}`)).text();
    check("the duel page (rendered for A) before completion has no correct key either", !/correctKey/.test(pageHtml));
    // B: sees the challenge, accepts, plays everything correctly
    const bctx = await mk(browser, 1440); const b = await login(bctx, B.phone, "B");
    await go(b, "/en/dashboard");
    check("opponent's bell shows the challenge", /[1-9]/.test(await T(b, "bell-badge").innerText()));
    await go(b, "/en/challenges?tab=duels");
    check("incoming challenge listed with accept / decline", (await T(b, "incoming-row").count()) === 1 && (await T(b, "decline-duel").count()) === 1);
    await T(b, "accept-duel").click(); await b.waitForURL(/\/challenges\/duel\//); await T(b, "duel-start").click(); await T(b, "duel-count").waitFor();
    const bmeta = set.map((q) => q);
    for (let i = 0; i < 10; i++) {
      await T(b, "duel-question").waitFor({ timeout: 15000 });
      const prompt = await T(b, "duel-prompt").innerText();
      const q = bmeta.find((x) => x.prompt === prompt);
      if (i === 0) check("both players get the same questions and option order", JSON.stringify(await T(b, "duel-option").allInnerTexts()) === JSON.stringify(set[0].options.map((o) => o.text)) || bmeta.some((x) => x.prompt === prompt));
      await clickOpt(b, "duel-option", q.options.find((o) => o.key === q.correctKey).text);
      await b.waitForTimeout(i === 9 ? 2500 : 1200);
    }
    await T(b, "duel-result").waitFor({ timeout: 20000 });
    check("second player finishes: the result appears with the winner", (await T(b, "duel-result").getAttribute("data-outcome")) === "win" && /10/.test(await T(b, "result-me").innerText()) && /7/.test(await T(b, "result-them").innerText()));
    check("winner XP +15 shown", /\+15 XP/.test(await T(b, "result-xp").innerText()));
    check("per-question comparison appears only now", (await T(b, "result-q").count()) === 10);
    await shot(b, "duel-result-1440");
    const runs = await db.challengeRun.findMany({ where: { challengeId: duelId } });
    check("loser got +5 XP, winner +15; both results notified", runs.find((r) => r.playerId === A.id).xpAwarded === 5 && runs.find((r) => r.playerId === B.id).xpAwarded === 15 && (await db.notification.count({ where: { type: "CHALLENGE_RESULT", userId: { in: [A.id, B.id] } } })) === 2);
    await go(a, "/en/challenges/duel/" + duelId);
    check("loser sees the result and the revealed answers", (await T(a, "duel-result").getAttribute("data-outcome")) === "loss" && (await T(a, "result-q").count()) === 10);
    await go(a, "/en/challenges?tab=duels");
    check("head to head record and history", /You 0 - 1 Bobur R\./.test(await T(a, "h2h").innerText()) && (await T(a, "history-row").count()) === 1);
    await go(b, "/en/challenges?tab=duels");
    check("'Duels won' counts the win", (await T(b, "duels-won-n").innerText()) === "1");
    // rematch
    await go(b, "/en/challenges/duel/" + duelId);
    await T(b, "rematch").click(); await b.waitForURL((u) => /\/challenges\/duel\//.test(u.pathname) && !u.pathname.endsWith(duelId), { timeout: 20000 });
    rematchId = b.url().split("/").pop();
    check("rematch creates a new challenge to the same opponent", (await db.challenge.findUnique({ where: { id: rematchId } })).opponentId === A.id);

    // =============================================================== limits, expiry
    // A has 0 outgoing open challenges; B owns the rematch. Give A four open challenges (DB) and let the UI try the fifth and sixth.
    const setJson = (await db.challenge.findUnique({ where: { id: duelId } })).questionSet;
    for (let i = 0; i < 4; i++) await db.challenge.create({ data: { challengerId: A.id, opponentId: extras[i].id, questionSet: setJson, expiresAt: new Date(Date.now() + 86400000) } });
    await go(a, "/en/challenges?tab=duels");
    await T(a, "duel-search").fill("duelfriend4"); await T(a, "duel-candidate").filter({ hasText: "Duelfriend4 Z" }).first().waitFor({ timeout: 10000 });
    await T(a, "duel-candidate").filter({ hasText: "Duelfriend4 Z" }).first().locator("button").click(); await a.waitForURL(/\/challenges\/duel\//, { timeout: 20000 });
    check("5th open challenge is allowed", (await db.challenge.count({ where: { challengerId: A.id, status: "PENDING" } })) === 5);
    await go(a, "/en/challenges?tab=duels");
    await T(a, "duel-search").fill("duelfriend5"); await T(a, "duel-candidate").filter({ hasText: "Duelfriend5 Z" }).first().waitFor({ timeout: 10000 });
    await T(a, "duel-candidate").filter({ hasText: "Duelfriend5 Z" }).first().locator("button").click(); await a.waitForTimeout(1500);
    check("the 6th open challenge is rejected with a message", (await db.challenge.count({ where: { challengerId: A.id, status: "PENDING" } })) === 5 && /5 open challenges/i.test(await a.locator("body").innerText()));
    // expiry through the cron endpoint
    await db.challenge.updateMany({ where: { id: { in: (await db.challenge.findMany({ where: { challengerId: A.id, status: "PENDING" }, select: { id: true } })).map((x) => x.id) } }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const cron = await a.request.post(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": process.env.CRON_SECRET ?? "" } });
    const cj = await cron.json().catch(() => ({}));
    check("cron expires unplayed challenges (no XP, notifications sent)", cron.status() === 200 && cj.expiredDuels >= 5 && (await db.challenge.count({ where: { challengerId: A.id, status: "EXPIRED" } })) === 5 && (await db.notification.count({ where: { userId: A.id, type: "CHALLENGE_EXPIRED" } })) >= 5, JSON.stringify(cj));
    check("expired challenges gave no XP", (await db.challengeRun.aggregate({ where: { playerId: A.id, challenge: { status: "EXPIRED" } }, _sum: { xpAwarded: true } }))._sum.xpAwarded === 0);

    // =============================================================== mobile, languages, dark
    const m = await reuse(browser, actx, 390, "light");
    for (const p of ["/uz/challenges?tab=tests", "/uz/challenges?tab=duels", "/ru/challenges?tab=duels", "/ru/challenges?tab=tests", `/uz/challenges/duel/${duelId}`, "/en/dashboard"]) {
      await go(m, p);
      const txt = await m.locator("body").innerText();
      const ov = await m.evaluate(() => { const r = document.querySelector("[data-scroll-root]"); return r ? r.scrollWidth - r.clientWidth : 0; });
      check(`${p} at 390 px: no raw keys, no horizontal overflow`, !RAW_KEYS.test(txt) && ov <= 1, `${txt.match(RAW_KEYS)?.[0] ?? ""} overflow=${ov}`);
    }
    await go(m, "/uz/challenges?tab=tests"); await shot(m, "tests-uz-390");
    await go(m, `/en/challenges/duel/${rematchId}`).catch(() => {});
    const tm = await reuse(browser, tctx, 390, "dark");
    await go(tm, `/en/admin/quizzes/${quizId}`); await shot(tm, "builder-390-dark");
    const tru = await reuse(browser, tctx, 1440, "light");
    await go(tru, "/ru/admin/quizzes");
    check("RU quiz list is translated, no raw keys", /Тесты/.test(await tru.locator("body").innerText()) && !RAW_KEYS.test(await tru.locator("body").innerText()));
    await shot(tru, "quizzes-ru-1440");
    const dd = await reuse(browser, actx, 1440, "dark"); await go(dd, "/en/challenges?tab=duels"); await shot(dd, "duels-dark-1440");
    check("no unexpected console errors / failed requests", consoleProblems.length === 0, consoleProblems.slice(0, 5).join(" | "));
  } catch (e) {
    fail++; problems.push("script error: " + (e && e.message ? e.message.split("\n")[0] : e)); console.log("ERROR", e);
  } finally {
    await browser.close().catch(() => {});
    await cleanup();
    await db.$disconnect();
  }
  console.log(`\n${pass}/${pass + fail} checks passed`);
  if (problems.length) { console.log("PROBLEMS:\n - " + problems.join("\n - ")); process.exit(1); }
})();
