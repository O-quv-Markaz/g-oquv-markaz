/**
 * Step 7A (XP, leaderboard, notifications, practice): targeted end-to-end checks against the PRODUCTION server
 * (pnpm build && pnpm start). No env needed: the script creates its own teacher / group / students ("7A Test", e-mails
 * ending @7atest.invalid) with a random throw-away password that is never printed, and removes everything at the end.
 *   SHOTS=1 takes the review screenshots into OUT (default <tmp>/s7a).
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
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s7a")); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = !!process.env.SHOTS;
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
let pass = 0, fail = 0; const problems = []; const consoleProblems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(new Date());
const RAW_KEYS = /\b(practice|lb|xp|notif|dashboard|profile)\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)?\b/;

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
const mk = (browser, w = 1440, theme = "light") => browser.newContext({ viewport: { width: w, height: 900 }, permissions: ["microphone"] }).then(async (c) => {
  await c.addInitScript((t) => { localStorage.setItem("theme", t); document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "[data-scroll-root]{scroll-behavior:auto!important}"; document.head.appendChild(st); }); }, theme); return c; });
async function reuse(browser, from, w, theme, init) {
  const c = await browser.newContext({ viewport: { width: w, height: 900 }, permissions: ["microphone"], storageState: await from.storageState() });
  await c.addInitScript((t) => localStorage.setItem("theme", t), theme); if (init) await c.addInitScript(init);
  const p = await c.newPage(); watch(p, "A-clone"); return p;
}
async function login(ctx, phone, who) {
  const p = await ctx.newPage(); watch(p, who);
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(500); return r; };
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, `s7a-${name}.png`) }); };

async function cleanup() {
  const mats = await db.material.findMany({ where: { title: { startsWith: "7A Test" } }, select: { storagePath: true } });
  for (const m of mats) if (m.storagePath) fs.rmSync(path.join(storageRoot, m.storagePath), { force: true });
  await db.material.deleteMany({ where: { title: { startsWith: "7A Test" } } });
  await db.course.deleteMany({ where: { title: { startsWith: "7A Test" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@7atest.invalid" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "7A Test" } } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
  const hash = await bcrypt.hash(PW, 10);
  const mkUser = (n, role, name, extra = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000700${n}`, email: `u${n}@7atest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date(), ...extra } });
  const teacher = await mkUser(0, "TEACHER", "Tolib Teacher7A");
  const [A, B, C, D, E] = await Promise.all([mkUser(1, "STUDENT", "Lola Alieva"), mkUser(2, "STUDENT", "Murod Berdiyev"), mkUser(3, "STUDENT", "Nigora Karimova", { leaderboardVisible: false }), mkUser(4, "STUDENT", "Dilshod Left"), mkUser(5, "STUDENT", "Other Group")]);
  const group = await db.group.create({ data: { name: "7A Test group", teacherId: teacher.id, startDate: new Date(), status: "ACTIVE" } });
  const group2 = await db.group.create({ data: { name: "7A Test other group", teacherId: teacher.id, startDate: new Date(), status: "ACTIVE" } });
  for (const [s, st, g] of [[A, "ACTIVE", group], [B, "ACTIVE", group], [C, "ACTIVE", group], [D, "LEFT", group], [E, "ACTIVE", group2]]) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id, status: st } });
  // course with a lesson: text, an EMPTY text block, an EMPTY key-points block, 25 words
  const course = await db.course.create({ data: { title: "7A Test course", level: "A1", status: "PUBLISHED", visibility: "GROUPS", createdById: teacher.id } });
  await db.courseGroup.create({ data: { courseId: course.id, groupId: group.id } });
  const unit = await db.courseUnit.create({ data: { courseId: course.id, title: "Unit one" } });
  const blocks = { v: 1, blocks: [{ id: "b1", type: "text", markdown: "Real text block" }, { id: "b2", type: "text", markdown: "   " }, { id: "b3", type: "callout", markdown: "" }, { id: "b4", type: "vocabulary" }] };
  const lesson = await db.lesson.create({ data: { unitId: unit.id, title: "7A Test lesson", status: "PUBLISHED", blocks: JSON.stringify(blocks) } });
  for (let i = 0; i < 25; i++) await db.vocabularyItem.create({ data: { lessonId: lesson.id, order: i, word: `wordnumber${i + 100}`, translationUz: `tarjima ${i}`, translationRu: `перевод ${i}`, example: `Example ${i}.` } });
  // audio material for the shadowing tools
  const rel = `m/7atest/${crypto.randomBytes(8).toString("hex")}.wav`; fs.mkdirSync(path.join(storageRoot, "m/7atest"), { recursive: true }); fs.writeFileSync(path.join(storageRoot, rel), wav(6));
  const mat = await db.material.create({ data: { title: "7A Test audio", type: "AUDIO", category: "AUDIO", skill: "LISTENING", storagePath: rel, mimeType: "audio/wav", originalName: "tone.wav", sizeBytes: 60000, status: "PUBLISHED", visibility: "GROUPS", createdById: teacher.id, searchText: "7a test audio" } });
  await db.materialGroup.create({ data: { materialId: mat.id, groupId: group.id } });
  // daily goal 10 min; 580 s already studied today, so the next heartbeat crosses the goal
  await db.onboardingAnswer.create({ data: { userId: A.id, questionKey: "dailyGoal", value: JSON.stringify("10") } });
  await db.studyActivity.create({ data: { userId: A.id, date: today(), seconds: 580 } });
  // classmates' XP (written directly, like the backfill would)
  const give = async (u, pts, key) => { await db.xpEvent.create({ data: { userId: u.id, points: pts, reason: "LESSON", source: "LESSON", dedupeKey: `7atest:${key}`, dayKey: today() } }); await db.userStats.upsert({ where: { userId: u.id }, create: { userId: u.id, totalXp: pts, level: Math.floor(Math.sqrt(pts / 50)) + 1 }, update: { totalXp: pts } }); };
  await give(B, 90, "b"); await give(C, 200, "c"); await give(D, 500, "d"); await give(E, 700, "e");

  try {
    // =============================================================== student A: lesson, XP chip, daily goal
    const ctxA = await mk(browser); const a = await login(ctxA, A.phone, "A");
    await go(a, "/en/dashboard");
    check("top bar shows Level 1 and a thin XP bar", /Level 1/.test(await T(a, "level-label").innerText()) && (await T(a, "level-bar").count()) === 1);
    check("dashboard 'Demo data' labels are gone", !/Demo data/i.test(await a.locator("body").innerText()));
    check("dashboard words-due card says 0", /Words due today: 0/.test(await a.locator("body").innerText()));
    check("'Build your skills' tiles link to the Library by skill", (await T(a, "skill-reading").getAttribute("href")) === "/en/library?skill=READING");
    await go(a, `/en/learn/${course.id}/${lesson.id}`);
    const blocksText = await T(a, "lesson-blocks").innerText();
    check("empty text and empty key-points blocks are hidden for the student", /Real text block/.test(blocksText) && (await a.locator('[data-testid="callout"]').count()) === 0);
    // daily goal: first heartbeat crosses the goal (+10 once), a second one gives nothing more
    const beat = () => a.evaluate(async (id) => (await fetch("/api/learning/heartbeat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "lesson", id, seconds: 30, visible: true }) })).json(), lesson.id);
    const hb1 = await beat();
    check("reaching the daily goal gives +10 XP", hb1.xp && hb1.xp.awarded === 10, JSON.stringify(hb1));
    const hb2 = await beat();
    check("the daily goal bonus is given only once per day", !hb2.xp && (await db.xpEvent.count({ where: { userId: A.id, source: "DAILY_GOAL" } })) === 1);
    // complete the lesson: +20 XP chip
    await T(a, "mark-complete").click();
    await T(a, "xp-chip").waitFor({ timeout: 15000 });
    check("completing a lesson shows an animated +20 XP chip", /\+20 XP/.test(await T(a, "xp-chip").innerText()));
    await shot(a, "lesson-xp-chip-1440");
    await a.waitForTimeout(2800);
    check("lesson XP stored once (+20)", (await db.xpEvent.aggregate({ where: { userId: A.id, source: "LESSON" }, _sum: { points: true }, _count: true }))._count === 1);
    await go(a, "/en/dashboard");
    check("level bar shows the new XP (30 in level 1)", /30\/50/.test(await T(a, "level-badge").innerText()), await T(a, "level-badge").innerText());
    check("empty-block warning is for teachers only (not in student view)", (await a.locator('[data-testid="empty-block-warning"]').count()) === 0);

    // =============================================================== flashcards
    await go(a, "/en/practice");
    check("practice hub: 5 cards live + Challenges marked Coming soon", (await T(a, "practice-cards").locator('a[data-testid^="card-"]').count()) === 5 && /soon/i.test(await T(a, "card-challenges").innerText()));
    check("hub shows words due, best streak, minutes today", (await T(a, "stat-due").count()) === 1 && (await T(a, "stat-streak").count()) === 1 && (await T(a, "stat-minutes").count()) === 1);
    await go(a, "/en/practice/flashcards");
    await T(a, "deck-chooser").waitFor();
    check("deck chooser lists Due today and New words with counts", /25 new/.test(await T(a, "deck-new").innerText()));
    await T(a, "deck-new").click(); await T(a, "fc-session").waitFor();
    check("a round has up to 20 cards", /1\/20/.test(await T(a, "fc-count").innerText()));
    const front = await T(a, "fc-front").innerText();
    await a.keyboard.press("Space"); await a.waitForTimeout(600);
    check("Space flips the card (translation shown)", (await T(a, "fc-card").getAttribute("data-flipped")) === "true" && /tarjima/.test(await T(a, "fc-back").innerText()));
    await a.keyboard.press("1"); await a.waitForTimeout(500);
    await a.keyboard.press("Space"); await a.waitForTimeout(400); await a.keyboard.press("2"); await a.waitForTimeout(500);
    for (let i = 2; i < 20; i++) { await a.keyboard.press("Space"); await a.waitForTimeout(250); await a.keyboard.press("3"); await a.waitForTimeout(450); }
    await T(a, "fc-summary").waitFor({ timeout: 15000 });
    check("summary: 1 didn't know, 1 almost, 18 knew it, +18 XP", (await T(a, "sum-again").innerText()) === "1" && (await T(a, "sum-almost").innerText()) === "1" && (await T(a, "sum-good").innerText()) === "18" && /\+18 XP/.test(await T(a, "fc-xp").innerText()));
    const cards = await db.cardState.findMany({ where: { userId: A.id } });
    check("20 card states: 18 in box 2 (due in 2 days), the others stay in box 1", cards.length === 20 && cards.filter((c) => c.box === 2).length === 18 && cards.filter((c) => c.box === 1).length === 2);
    check("box 1 cards are due tomorrow, box 2 in two days (Tashkent midnight)", cards.every((c) => c.dueAt > new Date() && c.dueAt.getUTCHours() === 19));
    check("flashcard XP was recorded as FLASHCARD events", (await db.xpEvent.aggregate({ where: { userId: A.id, source: "FLASHCARD" }, _sum: { points: true } }))._sum.points === 18);
    // second round (5 new words) gives the level-up
    await T(a, "fc-summary").getByRole("button", { name: /Another round/ }).click(); await T(a, "deck-chooser").waitFor();
    check("nothing is due again today (reviewed cards moved to later days)", (await T(a, "deck-due").isDisabled()));
    await T(a, "deck-new").click(); await T(a, "fc-session").waitFor();
    check("5 new words are left for round two", /1\/5/.test(await T(a, "fc-count").innerText()));
    for (let i = 0; i < 5; i++) { await a.keyboard.press("Space"); await a.waitForTimeout(250); await a.keyboard.press("3"); await a.waitForTimeout(450); }
    await T(a, "fc-summary").waitFor({ timeout: 15000 });
    await T(a, "level-up").waitFor({ timeout: 10000 });
    check("level-up celebration appears (Level 2)", /Level 2!/.test(await T(a, "level-up").innerText()));
    await shot(a, "level-up-1440");
    await a.keyboard.press("Escape"); await a.waitForTimeout(500);
    check("level 2 stored in UserStats", (await db.userStats.findUnique({ where: { userId: A.id } })).level === 2);
    check("exactly one LEVEL_UP notification created", (await db.notification.count({ where: { userId: A.id, type: "LEVEL_UP" } })) === 1);
    // bell
    await go(a, "/en/dashboard");
    check("bell shows 1 unread", (await T(a, "bell-badge").innerText()) === "1");
    await T(a, "bell").click();
    check("bell dropdown lists the level-up", /Level 2 reached/.test(await T(a, "bell-menu").innerText()));
    await shot(a, "bell-open-1440");
    await T(a, "mark-all-read").click(); await a.waitForTimeout(600);
    check("mark all read clears the badge", (await T(a, "bell-badge").count()) === 0 && (await db.notification.count({ where: { userId: A.id, readAt: null } })) === 0);
    await go(a, "/en/notifications");
    check("full notifications page lists it", (await T(a, "notification-row").count()) === 1);

    // =============================================================== drills
    await go(a, "/en/practice/drills");
    await T(a, "mode-translation").click(); await T(a, "drill-session").waitFor();
    let sess = await db.drillSession.findFirst({ where: { userId: A.id }, orderBy: { createdAt: "desc" } });
    const qs = JSON.parse(sess.questions);
    check("drill has 10-15 questions", qs.length >= 10 && qs.length <= 15, String(qs.length));
    const html = await a.content();
    check("correct answers are not in the page before answering", !qs.some((q) => html.includes(q.correctKey)));
    const wrongSet = new Set([0, 1, 2]);
    for (let i = 0; i < qs.length; i++) {
      const q = qs[i]; const right = q.options.find((o) => o.key === q.correctKey).text; const wrong = q.options.find((o) => o.key !== q.correctKey).text;
      await T(a, "drill-option").filter({ hasText: new RegExp(`^${(wrongSet.has(i) ? wrong : right).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }).first().click();
      await T(a, "drill-feedback").waitFor();
      if (i === 0) { check("wrong answer shows red feedback and the right answer", (await T(a, "drill-feedback").getAttribute("data-correct")) === "false" && new RegExp(right).test(await T(a, "drill-feedback").innerText())); await shot(a, "drill-feedback-390"); }
      await T(a, "drill-next").click(); await a.waitForTimeout(250);
    }
    await T(a, "drill-summary").waitFor({ timeout: 15000 });
    check("drill results show accuracy, XP and the mistakes to review", /\+10 XP/.test(await T(a, "drill-xp").innerText()) && (await T(a, "drill-mistakes").locator("li").count()) === 3);
    const wrongItem = await db.cardState.findUnique({ where: { userId_vocabularyItemId: { userId: A.id, vocabularyItemId: qs[0].itemId } } });
    check("a wrong answer moves the card back to box 1", wrongItem && wrongItem.box === 1);
    check("drill XP given exactly once", (await db.xpEvent.count({ where: { userId: A.id, source: "DRILL" } })) === 1);
    // type mode: one typo is "almost correct"
    await T(a, "drill-summary").getByRole("button", { name: /Another round/ }).click();
    await T(a, "mode-type").click(); await T(a, "drill-input").waitFor();
    sess = await db.drillSession.findFirst({ where: { userId: A.id }, orderBy: { createdAt: "desc" } });
    const tq = JSON.parse(sess.questions)[0];
    await T(a, "drill-input").fill(tq.accepted + "x"); await T(a, "drill-check").click(); await T(a, "drill-feedback").waitFor();
    check("typing a long word with one typo is 'almost correct'", /Almost correct/.test(await T(a, "drill-feedback").innerText()));
    // match pairs + listening render
    await go(a, "/en/practice/drills"); await T(a, "mode-match").click(); await T(a, "match-board").waitFor();
    check("match pairs board with a timer", (await T(a, "match-left").count()) === 5 && (await T(a, "match-right").count()) === 5 && (await T(a, "match-timer").count()) === 1);
    const ms = JSON.parse((await db.drillSession.findFirst({ where: { userId: A.id }, orderBy: { createdAt: "desc" } })).questions);
    const r0 = ms.filter((q) => q.round === 0);
    await T(a, "match-left").filter({ hasText: r0[0].prompt }).first().click();
    await T(a, "match-right").filter({ hasText: new RegExp(`^${r0[0].options.find((o) => o.key === r0[0].correctKey).text}$`) }).first().click(); await a.waitForTimeout(800);
    check("a correct pair turns green and locks", (await T(a, "match-left").filter({ hasText: r0[0].prompt }).first().isDisabled()));
    await shot(a, "match-1440");

    // =============================================================== leaderboard (A, then opt-out)
    await go(a, "/en/leaderboard");
    check("podium shows first name + last initial", (await T(a, "podium-name").allInnerTexts()).every((n) => /^[A-Z][a-z]+ [A-Z]\.$/.test(n)) && /Murod B\./.test(await T(a, "leaderboard").innerText()));
    const lbText = await T(a, "leaderboard").innerText();
    check("opted-out classmate, left student and other group are not listed", !/Nigora|Dilshod|Other G/.test(lbText));
    check("pinned You row with rank and XP gap", /#2/.test(await T(a, "you-rank").innerText()) && /XP to pass Murod B\./.test(await T(a, "you-row").innerText()), await T(a, "you-row").innerText());
    await shot(a, "leaderboard-1440");
    await go(a, "/en/leaderboard?scope=center&period=all");
    check("whole-center board includes the other group but never the opted-out student", /Other G\./.test(await T(a, "leaderboard").innerText()) && !/Nigora/.test(await T(a, "leaderboard").innerText()), (await T(a, "leaderboard").innerText()).replace(/\n+/g, " | ").slice(0, 300));
    await go(a, `/en/leaderboard?group=${group2.id}&scope=group`);
    check("a student cannot open another group's board (falls back to own group)", !/Other G\./.test(await T(a, "leaderboard").innerText()));

    // student B and the opted-out C
    const ctxB = await mk(browser); const b = await login(ctxB, B.phone, "B");
    await go(b, "/en/leaderboard");
    check("B sees A as 'Lola A.'", /Lola A\./.test(await T(b, "leaderboard").innerText()));
    const apiB = await b.evaluate(async () => (await fetch("/api/notifications")).json());
    check("B only gets B's own notifications (none), never A's", apiB.ok && apiB.items.length === 0);
    check("students cannot open staff pages (403) and the staff leaderboard", (await go(b, "/en/admin/leaderboard")).status() === 403);
    await go(a, "/en/profile");
    await T(a, "lb-switch").click(); await a.waitForTimeout(1200);
    check("profile switch 'Show me on leaderboards' saves", (await db.user.findUnique({ where: { id: A.id } })).leaderboardVisible === false);
    await go(b, "/en/leaderboard");
    check("opted-out A disappears for B", !/Lola A\./.test(await T(b, "leaderboard").innerText()), (await T(b, "leaderboard").innerText()).replace(/\n+/g, " | ").slice(0, 400));
    await go(a, "/en/leaderboard");
    check("A still sees their own private rank + a note", (await T(a, "you-row").count()) === 1 && (await T(a, "private-note").count()) === 1);
    await go(a, "/en/profile"); await T(a, "lb-switch").click(); await a.waitForTimeout(1000);
    check("switching back on makes A visible again", (await db.user.findUnique({ where: { id: A.id } })).leaderboardVisible === true);
    const ctxC = await mk(browser, 390, "dark"); const c = await login(ctxC, C.phone, "C");
    await go(c, "/en/leaderboard");
    check("opted-out C sees their own private rank", (await T(c, "you-row").count()) === 1);
    await shot(c, "leaderboard-390-dark");
    // staff view: full names, own groups only
    const ctxT = await mk(browser); const t = await login(ctxT, teacher.phone, "teacher");
    await go(t, "/en/admin/leaderboard");
    check("teacher sees full names including the opted-out student", /Nigora Karimova/.test(await T(t, "leaderboard").innerText()) && /Murod Berdiyev/.test(await T(t, "leaderboard").innerText()));
    check("teacher cannot open the student practice pages", (await go(t, "/en/practice")).status() === 403);

    // =============================================================== shadowing tools (library audio)
    await go(a, `/en/library/${mat.id}`);
    await T(a, "audio-player").waitFor();
    await T(a, "audio-toggle").click(); await a.waitForTimeout(900);
    await T(a, "ab-set-a").click(); await a.waitForTimeout(1500);
    await T(a, "ab-set-b").click(); await a.waitForTimeout(300);
    check("A-B loop: both points set and loop turned on", /^A /.test(await T(a, "ab-set-a").innerText()) && /^B /.test(await T(a, "ab-set-b").innerText()) && (await T(a, "ab-toggle").getAttribute("aria-checked")) === "true");
    await a.waitForTimeout(3000);
    const tm = await T(a, "audio-time").innerText();
    check("playback stays inside the loop", Number(tm.split(":")[1]) < 4, tm);
    await T(a, "ab-toggle").click();
    check("loop can be switched off", (await T(a, "ab-toggle").getAttribute("aria-checked")) === "false");
    await T(a, "ab-clear").click();
    check("clear removes both points", /Set A/.test(await T(a, "ab-set-a").innerText()));
    check("speed buttons are still there", (await a.locator('[data-testid^="speed-"]').count()) === 4);
    check("privacy note says recordings are never uploaded", /never uploaded/.test(await T(a, "rec-privacy").innerText()));
    const posts = []; a.on("request", (r) => { if (r.method() !== "GET" && !/\/_next|heartbeat|_rsc/.test(r.url())) posts.push(r.url()); });
    await T(a, "rec-start").click(); await T(a, "rec-timer").waitFor(); await a.waitForTimeout(1800);
    await T(a, "rec-stop").click(); await T(a, "rec-play").waitFor();
    check("record -> stop -> play / compare / delete are offered", (await T(a, "rec-compare").count()) === 1 && (await T(a, "rec-delete").count()) === 1);
    await shot(a, "audio-shadowing-1440");
    check("nothing was uploaded while recording", posts.length === 0, posts.join(","));
    await T(a, "rec-delete").click();
    check("delete removes the recording", (await T(a, "rec-play").count()) === 0);
    const dp = await reuse(browser, ctxA, 1440, "light", () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError")); });
    await go(dp, `/en/library/${mat.id}`); await T(dp, "rec-start").click(); await T(dp, "rec-denied").waitFor({ timeout: 8000 });
    check("denied microphone permission shows a friendly message", /blocked/i.test(await T(dp, "rec-denied").innerText()));
    const np = await reuse(browser, ctxA, 1440, "light", () => { navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("none", "NotFoundError")); });
    await go(np, `/en/library/${mat.id}`); await T(np, "rec-start").click(); await T(np, "rec-nomic").waitFor({ timeout: 8000 });
    check("no microphone shows a friendly message", /No microphone/i.test(await T(np, "rec-nomic").innerText()));
    const up = await reuse(browser, ctxA, 1440, "light", () => { delete window.MediaRecorder; });
    await go(up, `/en/library/${mat.id}`); await T(up, "rec-unsupported").waitFor({ timeout: 8000 });
    check("unsupported browser shows a message and hides the record button", (await T(up, "rec-start").count()) === 0);

    // =============================================================== focus timer, methods, i18n, mobile
    const before = (await db.userStats.findUnique({ where: { userId: A.id } })).totalXp;
    await go(a, "/en/practice/focus");
    await T(a, "len-15").click(); check("focus timer shows 15:00", /15:00/.test(await T(a, "timer-text").innerText()));
    await T(a, "timer-toggle").click(); await a.waitForTimeout(2300);
    check("timer counts down", !/15:00/.test(await T(a, "timer-text").innerText()));
    await T(a, "timer-toggle").click(); await T(a, "timer-reset").click();
    check("pause and reset work", /15:00/.test(await T(a, "timer-text").innerText()));
    check("focus timer gives no XP and no study minutes", (await db.userStats.findUnique({ where: { userId: A.id } })).totalXp === before);
    await go(a, "/en/practice/methods");
    check("learning methods hub has 8 methods with 3 steps each", (await a.locator('[data-testid^="method-"]').count()) === 8 && (await a.locator('[data-testid^="method-"] ol li').count()) === 24);
    // mobile 390 px, Uzbek and Russian
    const m = await reuse(browser, ctxA, 390, "light");
    for (const [loc, p] of [["uz", "/uz/practice"], ["uz", "/uz/leaderboard"], ["ru", "/ru/practice/methods"], ["ru", "/ru/practice/drills"], ["uz", "/uz/practice/flashcards"], ["en", "/en/dashboard"]]) {
      await go(m, p);
      const txt = await m.locator("body").innerText();
      const ov = await m.evaluate(() => { const r = document.querySelector("[data-scroll-root]"); return r ? r.scrollWidth - r.clientWidth : 0; });
      check(`${p} at 390 px: no raw translation keys, no horizontal overflow`, !RAW_KEYS.test(txt) && ov <= 1, `${txt.match(RAW_KEYS)?.[0] ?? ""} overflow=${ov}`);
    }
    await go(m, "/uz/practice"); await shot(m, "practice-uz-390");
    await go(m, "/en/practice/flashcards"); await T(m, "deck-new").click().catch(() => {}); await T(m, "fc-session").waitFor().catch(() => {}); await shot(m, "flashcards-390");
    await go(m, "/en/practice/focus"); await shot(m, "focus-390");
    const r = await reuse(browser, ctxA, 1440, "dark");
    await go(r, "/ru/practice/methods"); await shot(r, "methods-ru-1440-dark");
    check("RU methods page translated", /Интервальное повторение/.test(await r.locator("body").innerText()));
    // teacher editor warning
    await go(t, `/en/admin/courses/${course.id}/lessons/${lesson.id}`);
    check("lesson editor warns about empty text / key-points blocks", (await T(t, "empty-block-warning").count()) === 1);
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
