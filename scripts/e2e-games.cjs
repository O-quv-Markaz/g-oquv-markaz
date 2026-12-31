/**
 * Sunday competitions (games): end-to-end against the PRODUCTION server (pnpm build && pnpm start).
 * An admin makes a competition, builds teams (new teams + random split), plays Jeopardy, tug of war, race and the wheel on the projector
 * screen with the keyboard, finishes it; a student then sees only the result. Then the OFFLINE scenario (browser offline mode): import, teams,
 * all four games, prize, finish without the internet, and the automatic sync when it is back. No outside service is called.
 * Test data: names with "EGames", phones +99871004xxxx, e-mail @egames.invalid; everything is removed at the end. The password is random and never printed.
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
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const RAW = /\bgames\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;

async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: "@egames.invalid" } }, { fullName: { contains: "EGames" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const comps = await db.gameCompetition.findMany({ where: { createdById: { in: ids } }, select: { id: true } });
  await db.gameCompetition.deleteMany({ where: { id: { in: comps.map((c) => c.id) } } });
  await db.gameQuestion.deleteMany({ where: { createdById: { in: ids } } });
  await db.gamePrize.deleteMany({ where: { name: { startsWith: "EGames" } } });
  await db.gameCategory.deleteMany({ where: { name: { startsWith: "EGames" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "EGames" } } });
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...comps.map((c) => c.id)] } }] } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}
async function login(ctx, phone) {
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}

(async () => {
  await cleanup();
  const hash = await bcrypt.hash(PW, 10);
  const mk = (role, name, phone) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone, email: `${phone.slice(-4)}@egames.invalid`, passwordHash: hash, mustChangePassword: false, preferredLocale: "en", onboardingCompletedAt: new Date(), phoneVerifiedAt: new Date() } });
  const admin = await mk("ADMIN", "Admin EGames", "+998710040000");
  const studs = [];
  for (let i = 1; i <= 4; i++) studs.push(await mk("STUDENT", `Pupil${i} EGames`, `+99871004000${i}`));
  const group = await db.group.create({ data: { name: "EGames group", teacherId: admin.id, startDate: new Date("2027-01-01T00:00:00Z"), capacity: 10, monthlyFee: 1 } });
  for (const s of studs) await db.enrollment.create({ data: { studentId: s.id, groupId: group.id } });
  const cats = await db.gameCategory.findMany({ orderBy: { order: "asc" }, take: 5 });
  let k = 0;
  for (const c of cats) for (const pts of [100, 200, 300, 400, 500]) await db.gameQuestion.create({ data: { categoryId: c.id, level: "BEGINNER", difficulty: 1, points: pts, text: `EGames question ${++k}`, answer: `EGames answer ${k}`, createdById: admin.id } });

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 } });
  const p = await login(ctx, admin.phone);

  // competition
  await p.goto(`${BASE}/en/admin/games`, { waitUntil: "networkidle", timeout: 120000 });
  check("no raw message keys on the games page", !RAW.test(await p.locator("body").innerText()));
  await p.fill("#gc-title", "EGames Sunday cup"); await T(p, "game-comp-save").click();
  await p.waitForURL(/\/admin\/games\/c[a-z0-9]+$/, { timeout: 60000 });
  const compId = p.url().split("/").pop();
  check("a competition is created", !!(await db.gameCompetition.findUnique({ where: { id: compId } })));

  // teams: 2 new teams, random split of the 4 students, then save
  await T(p, "game-teams-count").fill("2"); await T(p, "game-teams-make").click();
  await T(p, "game-team-1").waitFor();
  await T(p, "game-teams-random").click(); // nothing ticked: refused, never the whole center
  check("random split with nobody ticked is refused", (await p.evaluate(() => document.querySelector('[data-testid="game-team-0"]').querySelectorAll("li").length)) === 1);
  for (let i = 1; i <= 4; i++) await p.check(`[aria-label="Pupil${i} EGames"]`, { force: true });
  await T(p, "game-teams-random").click();
  const sizes = await p.evaluate(() => [0, 1].map((i) => document.querySelector(`[data-testid="game-team-${i}"]`).querySelectorAll("li").length));
  check("the random split is even (2 + 2)", sizes[0] === 2 && sizes[1] === 2, sizes.join());
  await T(p, "game-teams-save").click(); await p.waitForTimeout(1500);
  check("teams are saved with their students", (await db.gameTeam.count({ where: { competitionId: compId } })) === 2 && (await db.gameTeamMember.count({ where: { competitionId: compId } })) === 4);

  async function newGame(type) {
    await T(p, `game-type-${type}`).click();
    return type;
  }
  // ---- Jeopardy
  await p.waitForSelector('[data-testid="game-new"]');
  await newGame("JEOPARDY");
  await T(p, "game-create").click();
  await p.waitForURL(/\/play\//, { timeout: 60000 });
  await T(p, "game-board").waitFor();
  check("the projector screen covers the window", await p.evaluate(() => { const r = document.querySelector('[data-testid="game-screen"]').getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1; }));
  await T(p, "game-cell-0-0").click();
  check("the question opens large", await T(p, "game-q-text").isVisible());
  check("the card flips in (flip class, grows out of its cell)", (await T(p, "game-card").getAttribute("data-phase")) === "in" && /g-flip-in/.test(await T(p, "game-card").getAttribute("class")));
  check("the question text appears a little later (delayed text animation)", /g-text-in/.test(await T(p, "game-q-text").getAttribute("class")));
  await p.keyboard.press(" ");
  check("Space shows the answer", await T(p, "game-answer").isVisible());
  check("the answer slides up with a glow", /g-rise/.test(await T(p, "game-answer").getAttribute("class")) && (await p.locator(".g-glow").count()) >= 1);
  await p.keyboard.press("1"); await p.waitForTimeout(250);
  check("a +100 flies towards the team", (await p.locator('[data-testid="game-fly"]').count()) >= 1 && /\+100/.test(await p.locator('[data-testid="game-fly"]').first().innerText()));
  check("the team tile pulses", (await p.locator("[data-score-id].g-pulse").count()) >= 1);
  await p.waitForTimeout(1500);
  check("key 1 gives the points to team 1 (counted up to the end) and closes the cell", (await T(p, "game-cell-0-0").isDisabled()) && (await p.locator('[data-testid^="game-score-"]').evaluateAll((els) => els.some((e) => e.getAttribute("data-value") === "100" && e.textContent === "100"))));
  check("the closed cell is dimmed", /g-dim/.test(await T(p, "game-cell-0-0").getAttribute("class")));
  // a wrong answer / nobody (0): the card shakes
  await T(p, "game-cell-1-0").click(); await p.keyboard.press(" "); await p.keyboard.press("0"); await p.waitForTimeout(150);
  check("nobody (0): the card shakes", (await T(p, "game-card").getAttribute("data-phase")) === "shake");
  await p.waitForTimeout(1500);
  await p.waitForTimeout(900);
  await p.reload({ waitUntil: "networkidle" });
  check("a refresh keeps the game", await T(p, "game-cell-0-0").isDisabled());
  let sawBonus = false;
  for (let i = 0; i < 40; i++) {
    await p.waitForFunction(() => !document.querySelector('[data-testid="game-card-layer"]'), null, { timeout: 15000 });
    const cells = p.locator('[data-testid^="game-cell-"]:enabled');
    if ((await cells.count()) === 0) break;
    await cells.first().click();
    if (await p.locator('[data-testid="game-bonus-text"]').count()) { sawBonus = true; check("the x2 bonus cell shows its own gold glow and the x2 BONUS text", (await p.locator('[data-testid="game-bonus-glow"]').count()) === 1 && /g-bonus/.test(await T(p, "game-bonus-text").getAttribute("class"))); }
    await p.keyboard.press(" "); await p.keyboard.press("1");
  }
  check("the bonus cell was met on the board", sawBonus);
  await T(p, "game-jeopardy-done").waitFor({ timeout: 15000 });
  check("the end of Jeopardy: winner card and confetti", (await p.locator('[data-testid="game-winner-card"]').count()) >= 1 && (await p.locator('[data-testid="game-confetti"]').count()) === 1);
  await T(p, "game-finish-match").click();
  await p.waitForURL(new RegExp(`/admin/games/${compId}$`), { timeout: 60000 });
  const jm = await db.gameMatch.findFirst({ where: { competitionId: compId, type: "JEOPARDY" }, include: { results: true } });
  const best = jm.results.find((r) => r.rank === 1);
  check("Jeopardy is saved: team 1 has all points (the 100 + 24 cells + the double bonus)", jm.status === "FINISHED" && jm.results.length === 2 && best.isWinner && best.score >= 7500, JSON.stringify(jm.results.map((r) => r.score)));

  // ---- Tug of war (2 steps)
  await newGame("TUG");
  const nums = p.locator('[data-testid="game-new"] input[type=number]:visible');
  await nums.nth(1).fill("2"); // steps
  await T(p, "game-create").click(); await p.waitForURL(/\/play\//, { timeout: 60000 });
  await T(p, "game-marker").waitFor();
  const pct0 = Number(await T(p, "game-marker").getAttribute("data-pct"));
  await p.keyboard.press(" "); await p.keyboard.press("1"); await p.waitForTimeout(900);
  const pct1 = Number(await T(p, "game-marker").getAttribute("data-pct"));
  check("the marker moves towards the team that answered", pct0 === 50 && pct1 < 50, `${pct0} -> ${pct1}`);
  check("the marker slides with a transform (not left/top)", await p.evaluate(() => { const m = document.querySelector('[data-testid="game-marker"]'); return getComputedStyle(m).transform !== "none" && getComputedStyle(m).transitionProperty.includes("transform"); }));
  check("the rope gets a pull effect on the winning side", /g-tug-a/.test(await T(p, "game-rope").getAttribute("class")));
  await p.keyboard.press("1");
  await T(p, "game-tug-done").waitFor({ timeout: 10000 });
  check("reaching the line ends the game with a winner card and confetti", (await T(p, "game-winner-card").isVisible()) && (await p.locator('[data-testid="game-confetti"]').count()) === 1);
  await T(p, "game-finish-match").click(); await p.waitForURL(new RegExp(`/admin/games/${compId}$`), { timeout: 60000 });
  const tm = await db.gameMatch.findFirst({ where: { competitionId: compId, type: "TUG" }, include: { results: true } });
  check("tug of war is saved: 100 and 0", tm.status === "FINISHED" && tm.results.map((r) => r.score).sort((a, b) => a - b).join() === "0,100");

  // ---- Race (finish after 3 steps)
  await newGame("RACE");
  await p.locator('[data-testid="game-new"] input[type=number]:visible').nth(1).fill("3");
  await T(p, "game-create").click(); await p.waitForURL(/\/play\//, { timeout: 60000 });
  await T(p, "game-lanes").waitFor();
  await p.keyboard.press("2"); await p.waitForTimeout(300);
  check("a correct answer moves the lane forward", Number(await T(p, "game-lane-1").getAttribute("data-distance")) === 1);
  check("the hero hops at the step", (await p.locator(".g-hop").count()) >= 1);
  await p.keyboard.press("2"); await p.keyboard.press("2");
  await p.waitForSelector('[data-testid="game-lane-win"]', { state: "attached", timeout: 10000 });
  check("the winner's lane flashes at the finish", (await p.locator('[data-testid="game-lane-win"]').count()) === 1);
  await T(p, "game-race-done").waitFor({ timeout: 10000 });
  await T(p, "game-finish-match").click(); await p.waitForURL(new RegExp(`/admin/games/${compId}$`), { timeout: 60000 });
  const rm = await db.gameMatch.findFirst({ where: { competitionId: compId, type: "RACE" }, include: { results: true } });
  check("race is saved: 1st gets 100, 2nd 70", rm.results.map((r) => r.score).sort((a, b) => b - a).join() === "100,70");

  // ---- Wheel
  await newGame("WHEEL");
  await T(p, "game-create").click(); await p.waitForURL(/\/play\//, { timeout: 60000 });
  await T(p, "game-spin").click();
  await T(p, "game-wheel-result").waitFor({ timeout: 15000 });
  const winnerName = await T(p, "game-wheel-result").locator("p").nth(1).innerText();
  const angle = Number(await p.locator('[data-testid="game-wheel-rot"]').getAttribute("data-angle"));
  const idx = Math.floor((((360 - (angle % 360)) % 360) / 360) * 2);
  check("the wheel stops on the slice it announced", ["Team 1", "Team 2"].includes(winnerName) && winnerName === `Team ${idx + 1}`, `${winnerName} @${angle}`);
  check("the chosen slice lights up and confetti falls", (await p.locator('[data-testid="game-wheel-flash"]').count()) === 1 && (await p.locator('[data-testid="game-confetti"]').count()) === 1);
  await p.emulateMedia({ reducedMotion: "reduce" });
  check("prefers-reduced-motion: the animations are off", await p.evaluate(() => { const f = document.querySelector('[data-testid="game-wheel-flash"]'); const c = document.querySelector(".g-confetti"); return getComputedStyle(f).animationName === "none" && getComputedStyle(c).display === "none"; }));
  await p.emulateMedia({ reducedMotion: "no-preference" });
  check("sound is off by default and can be switched", (await T(p, "game-sound").getAttribute("aria-pressed")) === "false");
  await T(p, "game-finish-match").click(); await p.waitForURL(new RegExp(`/admin/games/${compId}$`), { timeout: 60000 });

  // ---- prize and finish
  await p.fill('[data-testid="game-award-prize"]', "EGames medal"); await T(p, "game-award-give").click(); await p.waitForTimeout(1500);
  check("a prize goes to a team", (await db.gamePrizeAward.count({ where: { competitionId: compId, prizeName: "EGames medal", teamId: { not: null } } })) === 1);
  await T(p, "game-finish").click();
  await p.locator('[role=dialog] button:has-text("Finish competition")').click(); await p.waitForTimeout(1800);
  const comp = await db.gameCompetition.findUnique({ where: { id: compId }, include: { teams: true } });
  check("the competition is finished with ranks and one winner", comp.status === "FINISHED" && comp.teams.filter((t) => t.isWinner).length === 1 && comp.teams.every((t) => t.finalScore !== null));

  // ---- CSV import of questions
  await p.goto(`${BASE}/en/admin/games/questions`, { waitUntil: "networkidle", timeout: 120000 });
  check("the question bank has an Import button", await T(p, "game-import-open").isVisible());
  await T(p, "game-import-open").click();
  const [dl] = await Promise.all([p.waitForEvent("download"), T(p, "game-import-sample").click()]);
  const sampleText = fs.readFileSync(await dl.path(), "utf8");
  check("the sample CSV downloads with the header and example rows", /category,level,question,answer,options,difficulty/.test(sampleText) && /Vocabulary,BEGINNER/.test(sampleText));
  const csvFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gq-")), "q.csv");
  fs.writeFileSync(csvFile, ["category,level,question,answer,options,difficulty", "EGames Import Topic,BEGINNER,EGames imp one,a,b|c,2", "Grammar,Elementary,EGames imp two,a,,", "Grammar,WRONG,EGames imp bad level,a,,1", "Grammar,BEGINNER,EGames imp no answer,,,1", "grammar,Elementary,egames imp two,again,,1", ""].join("\n"));
  await p.setInputFiles('[data-testid="game-import-file"]', csvFile);
  await T(p, "game-import-report").waitFor({ timeout: 30000 });
  check("the check shows 2 good rows, 1 duplicate, 2 errors with their lines", (await T(p, "game-import-valid").innerText()) === "2" && (await T(p, "game-import-dups").innerText()) === "1" && (await T(p, "game-import-errs").innerText()) === "2");
  const errTable = await T(p, "game-import-error-rows").innerText();
  check("the bad lines (4 and 5) are named", /\b4\b/.test(errTable) && /\b5\b/.test(errTable));
  check("nothing is saved by the check", (await db.gameQuestion.count({ where: { text: { startsWith: "EGames imp" } } })) === 0);
  await T(p, "game-import-go").click(); await T(p, "game-import-close").waitFor({ timeout: 30000 });
  const imported = await db.gameQuestion.findMany({ where: { text: { startsWith: "EGames imp" } }, include: { category: true } });
  check("the good rows are saved, the bad and duplicate ones are skipped", imported.length === 2 && imported.every((q) => !/bad level|no answer/.test(q.text)));
  check("the new category is created", imported.some((q) => q.category.name === "EGames Import Topic"));
  await T(p, "game-import-close").click();
  await p.setInputFiles('[data-testid="game-import-file"]', csvFile).catch(() => {});
  await T(p, "game-import-open").click(); await p.setInputFiles('[data-testid="game-import-file"]', csvFile);
  await T(p, "game-import-report").waitFor({ timeout: 30000 });
  check("the same file again: nothing new to import", (await T(p, "game-import-valid").innerText()) === "0" && (await T(p, "game-import-go").isDisabled()));
  check("no raw message keys in the import window", !RAW.test(await p.locator("body").innerText()));

  // ======== OFFLINE: the whole games section without the internet, then the sync when it is back ========
  await p.goto(`${BASE}/en/admin/games`, { waitUntil: "networkidle", timeout: 120000 });
  await p.waitForSelector('[data-testid="offline-status"][data-ready="1"]', { timeout: 90000 });
  check("online: the page shows the 'Ready for offline' badge", /Ready for offline/.test(await T(p, "offline-badge").innerText()));
  await p.waitForFunction(async () => { const c = await caches.open("ziyora-pages-games-v1"); return !!(await c.match("/en/admin/games/offline")) && !!navigator.serviceWorker.controller; }, null, { timeout: 60000 });
  check("the service worker and the offline page are cached", true);
  const before = { comps: await db.gameCompetition.count(), questions: await db.gameQuestion.count() };
  await ctx.setOffline(true);
  await p.evaluate(() => { location.href = "/en/admin/games/offline"; });
  await T(p, "offline-home").waitFor({ timeout: 30000 });
  check("offline: the offline games page opens from the cache", true);
  check("offline: the question bank was downloaded", /Question bank: [1-9]/.test(await T(p, "offline-bank").innerText()) && (await p.locator('[data-testid="offline-no-snapshot"]').count()) === 0);
  check("offline: the screen says there is no internet", await T(p, "offline-now").isVisible());
  // CSV import (read from the file on this computer)
  const offCsv = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "gq-")), "off.csv");
  fs.writeFileSync(offCsv, ["category,level,question,answer,options,difficulty", "EGames Off Topic,BEGINNER,EGames off one,a,b|c,2", "EGames Off Topic,BEGINNER,EGames off two,b,,1", "EGames Off Topic,WRONG,EGames off bad level,a,,1"].join("\n"));
  await T(p, "game-import-open").click(); await p.setInputFiles('[data-testid="game-import-file"]', offCsv);
  await T(p, "game-import-report").waitFor({ timeout: 30000 });
  check("offline import: 2 good rows and 1 error are shown", (await T(p, "game-import-valid").innerText()) === "2" && (await T(p, "game-import-errs").innerText()) === "1");
  await T(p, "game-import-go").click(); await T(p, "game-import-close").waitFor({ timeout: 30000 }); await T(p, "game-import-close").click();
  check("offline import: nothing reached the server yet", (await db.gameQuestion.count({ where: { text: { startsWith: "EGames off " } } })) === 0);
  check("offline import: the unsent count is shown", /1 results waiting to be sent/.test(await T(p, "offline-pending").innerText()));
  // competition + teams
  await p.fill("#gc-title", "EGames offline cup"); await T(p, "game-comp-save").click();
  await T(p, "game-teams").waitFor({ timeout: 30000 });
  await T(p, "game-teams-count").fill("2"); await T(p, "game-teams-make").click(); await T(p, "game-team-1").waitFor();
  for (let i = 1; i <= 4; i++) await p.check(`[aria-label="Pupil${i} EGames"]`, { force: true });
  await T(p, "game-teams-random").click(); await T(p, "game-teams-save").click();
  await T(p, "game-new").waitFor({ timeout: 30000 });
  check("offline: teams are created and a game can be added", true);
  const oNums = () => p.locator('[data-testid="game-new"] input[type=number]:visible');
  const doneGame = async () => { await T(p, "game-finish-match").click(); await p.waitForSelector('[data-testid="game-screen"]', { state: "detached", timeout: 30000 }); await T(p, "game-new").waitFor({ timeout: 30000 }); };
  // Jeopardy (1 row) with a refresh in the middle
  await T(p, "game-type-JEOPARDY").click(); await oNums().first().fill("1"); await T(p, "game-create").click();
  await T(p, "game-board").waitFor({ timeout: 30000 });
  await T(p, "game-cell-0-0").click(); await p.keyboard.press(" "); await p.keyboard.press("1"); await p.waitForTimeout(1800);
  await p.reload({ waitUntil: "load" });
  await T(p, "game-board").waitFor({ timeout: 30000 });
  check("offline: a refresh keeps the game (IndexedDB)", await T(p, "game-cell-0-0").isDisabled());
  for (let i = 0; i < 12; i++) {
    await p.waitForFunction(() => !document.querySelector('[data-testid="game-card-layer"]'), null, { timeout: 15000 });
    const cells = p.locator('[data-testid^="game-cell-"]:enabled');
    if ((await cells.count()) === 0) break;
    await cells.first().click(); await p.keyboard.press(" "); await p.keyboard.press("1");
  }
  await T(p, "game-jeopardy-done").waitFor({ timeout: 15000 }); await doneGame();
  // Tug
  await T(p, "game-type-TUG").click(); await oNums().nth(1).fill("2"); await T(p, "game-create").click(); await T(p, "game-marker").waitFor({ timeout: 30000 })
  await p.keyboard.press(" "); await p.keyboard.press("1"); await p.waitForTimeout(900); await p.keyboard.press("1");
  await T(p, "game-tug-done").waitFor({ timeout: 10000 }); await doneGame();
  // Race
  await T(p, "game-type-RACE").click(); await oNums().nth(1).fill("3"); await T(p, "game-create").click(); await T(p, "game-lanes").waitFor({ timeout: 30000 });
  for (let i = 0; i < 3; i++) await p.keyboard.press("2");
  await T(p, "game-race-done").waitFor({ timeout: 10000 }); await doneGame();
  // Wheel
  await T(p, "game-type-WHEEL").click(); await T(p, "game-create").click(); await T(p, "game-spin").waitFor({ timeout: 30000 }); await T(p, "game-spin").click();
  await T(p, "game-wheel-result").waitFor({ timeout: 15000 }); await doneGame();
  check("offline: Jeopardy, tug of war, race and the wheel were all played", (await p.locator('[data-testid="game-matches"] li').count()) === 4 && (await p.locator('[data-testid="game-matches"] li:has-text("Finished")').count()) >= 3);
  await p.fill('[data-testid="game-award-prize"]', "EGames offline medal"); await T(p, "game-award-give").click(); await p.waitForTimeout(500);
  check("offline: a prize is given", (await p.locator('[data-testid="game-awards"] li').count()) === 1);
  await T(p, "game-finish").click(); await p.waitForTimeout(500);
  check("offline: the competition is finished with a winner", await p.locator("text=Winner").first().isVisible() && Number(await T(p, "offline-score").first().innerText()) > 0);
  check("offline: nothing was sent while offline", (await db.gameCompetition.count()) === before.comps && (await db.gameQuestion.count()) === before.questions);
  await p.reload({ waitUntil: "load" });
  await T(p, "offline-comp").waitFor({ timeout: 30000 });
  check("offline: a refresh keeps the finished competition and the unsent count", Number(await p.locator('[data-testid="offline-status"]').getAttribute("data-pending")) >= 2);
  // the internet is back: everything goes to the site by itself
  await ctx.setOffline(false);
  await p.waitForSelector('[data-testid="offline-status"][data-pending="0"]', { timeout: 60000 });
  check("online again: the unsent count goes to 0 by itself", /Everything is sent/.test(await T(p, "offline-all-sent").innerText()));
  const oc = await db.gameCompetition.findMany({ where: { title: "EGames offline cup" }, include: { teams: true, matches: { include: { results: true } }, awards: true } });
  check("synced: exactly one competition with its client id, finished", oc.length === 1 && !!oc[0].clientId && oc[0].status === "FINISHED");
  check("synced: 2 teams, 4 games with results, 1 prize, one winner", oc[0].teams.length === 2 && oc[0].matches.length === 4 && oc[0].matches.filter((m) => m.type !== "WHEEL").every((m) => m.results.length === 2) && oc[0].awards.length === 1 && oc[0].teams.filter((t) => t.isWinner).length === 1);
  check("synced: the 2 imported questions arrived once, with the new category", (await db.gameQuestion.count({ where: { text: { startsWith: "EGames off " } } })) === 2 && (await db.gameCategory.count({ where: { name: "EGames Off Topic" } })) === 1);
  await p.reload({ waitUntil: "load" }); await p.waitForTimeout(3000); await T(p, "offline-sync-now").click({ timeout: 1000 }).catch(() => {});
  check("a second send changes nothing (no duplicates)", (await db.gameCompetition.count({ where: { title: "EGames offline cup" } })) === 1 && (await db.gameQuestion.count({ where: { text: { startsWith: "EGames off " } } })) === 2);
  check("no raw message keys on the offline page", !RAW.test(await p.locator("body").innerText()));

  // ---- student
  const sctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  const sp = await login(sctx, studs[0].phone);
  await sp.goto(`${BASE}/en/games`, { waitUntil: "networkidle", timeout: 120000 });
  console.log("student url", sp.url());
  check("the student sees the finished competition", /EGames Sunday cup/.test(await sp.locator("body").innerText()));
  check("the student page does not scroll sideways on a phone", await sp.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await sp.locator('[data-testid="game-student-list"] a').first().click(); await sp.waitForSelector('[data-testid="game-result"]');
  const body = await sp.locator("body").innerText();
  check("the result shows teams, scores and members but no question text", /Winner/.test(body) && !/EGames question|EGames answer/.test(body));
  check("no raw message keys on the student pages", !RAW.test(body));
  const r = await sp.goto(`${BASE}/en/admin/games`, { waitUntil: "networkidle" });
  check("a student cannot open the admin games page", /403|forbidden/i.test(sp.url()) || r.status() >= 400 || !(await sp.locator('[data-testid="game-comp-form"]').count()));
  for (const loc of ["uz", "ru"]) {
    await p.goto(`${BASE}/${loc}/admin/games/${compId}`, { waitUntil: "networkidle" });
    check(`${loc}: no raw message keys`, !RAW.test(await p.locator("body").innerText()));
  }
  await browser.close();
  await cleanup(); await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error("E2E crashed:", e && e.message); try { await cleanup(); } catch {} process.exit(1); });
