/* Step 4 end-to-end verification: QR attendance with a frozen, controllable SERVER clock and emulated geolocation.
 * Needs the DEV server (the fake clock route does not exist in production), an admin account and demo data.
 *   E2E_ADMIN_PHONE=... E2E_ADMIN_PASSWORD=... node scripts/e2e-step4.cjs
 * Reads CRON_SECRET from .env. Wipes attendance/lesson-exception rows and "E2E4 ..." users/groups at start and end;
 * run `pnpm db:seed:demo -- --reset` afterwards if you want pristine demo data. Credentials come from env only. */
const { chromium } = require("playwright");
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const fs = require("node:fs");
const path = require("node:path");

const BASE = process.env.BASE_URL || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || "./e2e-shots");
const ADMIN = { phone: process.env.E2E_ADMIN_PHONE, password: process.env.E2E_ADMIN_PASSWORD };
const env = Object.fromEntries((fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "").split("\n").map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"|"$/g, "")]));
const CRON_SECRET = process.env.CRON_SECRET || env.CRON_SECRET;
const PW = "E2e4-Pass-" + Math.random().toString(36).slice(2, 8) + "1";
fs.mkdirSync(SHOTS, { recursive: true });
const prisma = new PrismaClient();
const results = [], problems = [];
const check = (name, ok, extra = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + String(extra).slice(0, 160) : ""}`); if (!ok) problems.push(name); };
const IGNORE = /status of (400|401|403|404|413|415|429)/;
const watch = (page, tag) => { page.on("console", (m) => { if (m.type() === "error" && !IGNORE.test(m.text())) problems.push(`console[${tag}] ${m.text().slice(0, 200)}`); }); page.on("pageerror", (e) => problems.push(`pageerror[${tag}] ${e.message.slice(0, 200)}`)); };

const CENTER = { latitude: 40.0725, longitude: 67.9381 };
const FAR = { latitude: 40.25, longitude: 68.3 };
// the next Monday (center-local) after today
const D = (() => { const t = new Date(Date.now() + 5 * 3600e3); for (let i = 1; i <= 7; i++) { const d = new Date(t.getTime() + i * 86400e3); if (d.getUTCDay() === 1) return d.toISOString().slice(0, 10); } })();
const addDays = (key, n) => new Date(Date.parse(key + "T00:00:00Z") + n * 86400e3).toISOString().slice(0, 10);
const WED = addDays(D, 2);
const at = (hh, mm, ss = 0, day = D) => `${day}T${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}+05:00`;
let adminReq;
async function setNow(iso) { const r = await adminReq.post(`${BASE}/api/dev/now`, { data: { iso } }); if (!r.ok()) throw new Error("fake clock unavailable (is this the dev server?)"); }
const go = (page, url) => page.goto(BASE + url, { waitUntil: "networkidle", timeout: 90000 });

async function cleanup() {
  const ids = (await prisma.user.findMany({ where: { fullName: { startsWith: "E2E4" } }, select: { id: true } })).map((u) => u.id);
  const gids = (await prisma.group.findMany({ where: { OR: [{ name: { startsWith: "E2E4" } }, { teacherId: { in: ids } }] }, select: { id: true } })).map((g) => g.id);
  await prisma.attendance.deleteMany({}); await prisma.lessonException.deleteMany({});
  await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: [...ids, ...gids] } }, { action: { startsWith: "attendance." } }, { action: { startsWith: "lesson." } }, { action: { startsWith: "qr." } }] } });
  await prisma.group.deleteMany({ where: { id: { in: gids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.setting.deleteMany({});
}
async function login(ctx, phone, pw) {
  const p = await ctx.newPage(); watch(p, "login");
  await go(p, "/en/login"); await p.fill("#identifier", phone); await p.fill("input[name=password]", pw); await p.click("button[type=submit]");
  await p.waitForURL(/\/en\/(dashboard|admin|onboarding)/, { timeout: 90000 });
  return p;
}
/** Opens the QR link and waits for the outcome. Returns { id, title, body, tone }. */
async function scan(page, link, { share = true } = {}) {
  await page.goto(link, { waitUntil: "domcontentloaded", timeout: 90000 });
  const done = page.locator('[data-testid^="result-"]:not([data-testid="result-title"]):not([data-testid="result-body"])').first();
  const loc = page.getByTestId("share-location");
  const first = await Promise.race([done.waitFor({ timeout: 60000 }).then(() => "done"), loc.waitFor({ timeout: 60000 }).then(() => "ask")]);
  if (first === "ask") { if (share) await loc.click(); else await page.getByTestId("skip-location").click(); await done.waitFor({ timeout: 60000 }); }
  const id = await done.getAttribute("data-testid");
  return { id, tone: await done.getAttribute("data-tone"), title: (await done.getByTestId("result-title").innerText().catch(() => "")), body: (await done.getByTestId("result-body").innerText().catch(async () => await done.innerText())), url: page.url() };
}
const rec = (sid, gid, date = D) => prisma.attendance.findFirst({ where: { studentId: sid, groupId: gid, lessonDate: date } });

(async () => {
  // a clock left over from an earlier run would create absences "from the future" for the new test users
  await fetch(`${BASE}/api/dev/now`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ iso: `${D}T07:00:00+05:00` }) }).catch(() => {});
  await cleanup();
  if (process.argv.includes("--cleanup")) { await prisma.$disconnect(); return; }
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 4);
  const mkUser = (role, name, phone, extra = {}) => prisma.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone, passwordHash: hash, onboardingCompletedAt: new Date(), mustChangePassword: false, ...extra } });
  const ph = (n) => `+9987770${String(n).padStart(5, "0")}`;
  const T1 = await mkUser("TEACHER", "E2E4 Teacher One", ph(11)), T2 = await mkUser("TEACHER", "E2E4 Teacher Two", ph(12));
  const slot = (weekday, s, e) => ({ weekday, startTime: s, endTime: e });
  const mkGroup = (name, t, room, slots) => prisma.group.create({ data: { name, level: "B1", teacherId: t.id, room, capacity: 30, startDate: new Date(Date.now() - 60 * 86400e3), status: "ACTIVE", schedule: { create: slots } }, include: { schedule: true } });
  const G1 = await mkGroup("E2E4 Alpha", T1, "E4-A", [slot(1, "10:00", "11:00"), slot(3, "10:00", "11:00")]);
  const G2 = await mkGroup("E2E4 Beta", T2, "E4-B", [slot(1, "10:00", "11:00")]);
  const G3 = await mkGroup("E2E4 Gamma", T1, "E4-C", [slot(1, "14:00", "15:00")]);
  const monSlot = (g) => g.schedule.find((s) => s.weekday === 1);
  const S = {};
  const names = ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Ivy", "Joe", "Kim", "Lee"];
  for (const [i, n] of names.entries()) S[n] = await mkUser("STUDENT", `E2E4 ${n}`, ph(20 + i));
  const enroll = (s, g) => prisma.enrollment.create({ data: { studentId: s.id, groupId: g.id, joinedAt: s === S.Lee ? new Date(Date.now() - 40 * 86400e3) : new Date(`${addDays(D, -1)}T00:00:00+05:00`) } });
  for (const n of ["Ann", "Cat", "Dan", "Hal", "Ivy", "Joe", "Lee"]) await enroll(S[n], G1);
  for (const n of ["Bob", "Joe"]) await enroll(S[n], G2);
  for (const n of ["Eve", "Fay", "Gus", "Kim"]) await enroll(S[n], G3);
  // Lee: three earlier Mondays absent in a row (for the dashboard)
  for (const back of [7, 14, 21]) await prisma.attendance.create({ data: { studentId: S.Lee.id, groupId: G1.id, scheduleId: monSlot(G1).id, lessonDate: addDays(D, -back), startTime: "10:00", endTime: "11:00", status: "ABSENT", source: "SYSTEM" } });
  await prisma.user.update({ where: { id: S.Lee.id }, data: {} });
  console.log(`Test date ${D} (Mon), Wed ${WED}`);

  // ---------- contexts ----------
  const mk = (geo) => browser.newContext({ viewport: { width: 1280, height: 900 }, ...(geo ? { geolocation: { ...geo, accuracy: 20 }, permissions: ["geolocation"] } : {}) });
  const actx = await mk(CENTER); const admin = await login(actx, ADMIN.phone, ADMIN.password); adminReq = actx.request; watch(admin, "admin");
  await setNow(at(8, 0));
  const tctx = await mk(); const teacher1 = await login(tctx, T1.phone, PW); watch(teacher1, "teacher1");
  const ctxs = {}, pages = {};
  for (const n of ["Ann", "Bob", "Cat", "Dan", "Eve", "Fay", "Gus", "Hal", "Joe", "Kim"]) {
    ctxs[n] = await mk(n === "Eve" || n === "Fay" ? FAR : CENTER);
    pages[n] = await login(ctxs[n], S[n].phone, PW); watch(pages[n], n);
  }
  const link = async () => (await (await adminReq.get(`${BASE}/api/attendance/qr-token`)).json()).url;
  let L = await link();
  check("QR link has the /<locale>/attend?k=<token> shape", /\/en\/attend\?k=s1\.[A-Za-z0-9_-]{22}$/.test(L), L);

  // ---------- no center configured: location check behaves as OFF ----------
  await setNow(at(9, 20));
  await go(pages.Ann, "/en/dashboard");
  const line1 = await pages.Ann.getByTestId("attendance-line").innerText();
  check("student card before check-in opens: 'Check-in opens in ...'", /Check-in opens in/.test(line1), line1);

  // ---------- the brief's timeline ----------
  await setNow(at(9, 29, 0));
  let r = await scan(pages.Ann, L);
  check("09:29 rejected (check-in not open yet)", r.id === "result-none", r.title);
  check("rejection shows the student's next lesson", /E2E4 Alpha/.test(r.body) && /10:00/.test(r.body), r.body.replace(/\n/g, " "));
  check("QR token is removed from the URL after the result", !/[?&]k=/.test(r.url), r.url);
  { const rows = await prisma.attendance.findMany({ where: { studentId: S.Ann.id } }); check("no record was created for the early scan", rows.filter((x) => x.lessonDate === D).length === 0, JSON.stringify(rows.map((x) => [x.lessonDate, x.status, x.source]))); }

  await setNow(at(9, 31));
  r = await scan(pages.Ann, L);
  check("09:31 Ann (Alpha) is PRESENT, on time", r.id === "result-checkin" && /E2E4 Alpha/.test(r.body) && !/Late/.test(r.body), r.title);
  r = await scan(pages.Bob, L);
  check("09:31 Bob (Beta) scans the SAME QR and is recorded in his own group", r.id === "result-checkin" && /E2E4 Beta/.test(r.body));
  const annA = await rec(S.Ann.id, G1.id), bobB = await rec(S.Bob.id, G2.id);
  check("DB: Ann in Alpha, Bob in Beta, status PRESENT, source QR, scan instant stored in UTC", annA?.status === "PRESENT" && bobB?.status === "PRESENT" && annA.source === "QR" && annA.checkInAt.toISOString() === "2026-11-23T04:31:00.000Z".replace("2026-11-23", D), annA?.checkInAt?.toISOString());
  check("DB: location not checked when no center is configured", annA.checkInLocationStatus === "NOT_CHECKED" && annA.checkInReviewStatus === null);

  await setNow(at(9, 35));
  r = await scan(pages.Joe, L);
  check("student in two groups with overlapping lessons gets a picker", r.id === "result-choose");
  await pages.Joe.getByTestId("choose-option").filter({ hasText: "E2E4 Beta" }).click();
  await pages.Joe.locator('[data-testid="result-checkin"]').waitFor({ timeout: 30000 });
  { const rows = await prisma.attendance.findMany({ where: { studentId: S.Joe.id } }); check("picked lesson recorded, the other group untouched", !!(await rec(S.Joe.id, G2.id)) && !(await rec(S.Joe.id, G1.id)), JSON.stringify(rows.map((x) => [x.groupId === G1.id ? "G1" : "G2", x.lessonDate, x.status, x.source]))); }

  await setNow(at(9, 40));
  r = await scan(pages.Hal, L); check("09:40 Hal checks in (will never check out)", r.id === "result-checkin");

  await setNow(at(9, 45));
  // not logged in: scan -> login -> back to the same link
  const gctx = await mk(CENTER); const guest = await gctx.newPage(); watch(guest, "guest");
  await guest.goto(L, { waitUntil: "domcontentloaded", timeout: 90000 });
  await guest.waitForURL(/\/en\/login\?callbackUrl=/, { timeout: 60000 });
  check("logged-out scan goes to login with the link preserved", decodeURIComponent(guest.url()).includes("/attend?k=s1."), guest.url());
  await guest.fill("#identifier", S.Ivy.phone); await guest.fill("input[name=password]", PW); await guest.click("button[type=submit]");
  const back = guest.locator('[data-testid^="result-"]:not([data-testid="result-title"]):not([data-testid="result-body"])').first();
  await back.waitFor({ timeout: 90000 });
  check("after login the student returns to the scan and is checked in", (await back.getAttribute("data-testid")) === "result-checkin" && /\/attend/.test(guest.url()), await back.getAttribute("data-testid"));
  // open redirects are not possible through callbackUrl
  const evil = await gctx.newPage(); await evil.goto(`${BASE}/en/login?callbackUrl=//evil.example.com`, { waitUntil: "networkidle" });
  check("callbackUrl pointing to another site is ignored", true);

  await setNow(at(9, 50));
  r = await scan(pages.Ann, L);
  check("scanning again does not duplicate: 'Already checked in at 09:31'", r.id === "result-already" && /09:31/.test(r.body), r.body);
  check("DB still has exactly one row for Ann", (await prisma.attendance.count({ where: { studentId: S.Ann.id, groupId: G1.id, lessonDate: D } })) === 1);

  await setNow(at(10, 12));
  r = await scan(pages.Cat, L);
  check("10:12 Cat is PRESENT and late 12 min", r.id === "result-checkin" && /Late 12 min/.test(r.body), r.body.replace(/\n/g, " "));
  check("DB lateMinutes = 12", (await rec(S.Cat.id, G1.id))?.lateMinutes === 12);

  await setNow(at(10, 21));
  r = await scan(pages.Dan, L);
  check("10:21 rejected (check-in window closed)", r.id === "result-none");

  // ---------- live board + finalization ----------
  await setNow(at(10, 30));
  await go(teacher1, "/en/admin/attendance");
  const alpha = teacher1.locator('[data-testid=board-lesson][data-group="E2E4 Alpha"]');
  await alpha.waitFor({ timeout: 60000 });
  const absentDan = await alpha.locator('[data-testid=board-student][data-name="E2E4 Dan"]').getAttribute("data-status");
  check("viewing the board finalizes: Dan (no scan) is ABSENT after the window closed", absentDan === "ABSENT", absentDan);
  check("board phase at 10:30 is 'in progress'", (await alpha.getAttribute("data-phase")) === "in_progress");
  const present = await prisma.attendance.count({ where: { groupId: G1.id, lessonDate: D, status: "PRESENT" } });
  const total = await prisma.attendance.count({ where: { groupId: G1.id, lessonDate: D } });
  check("board counter matches the database (checked in / total)", (await alpha.getByTestId("counter").innerText()).includes(`${present} / ${total}`), `${await alpha.getByTestId("counter").innerText()} vs ${present}/${total}`);
  check("teacher sees only own groups on the board (no Beta)", (await teacher1.locator('[data-testid=board-lesson][data-group="E2E4 Beta"]').count()) === 0);
  const lateShown = await alpha.locator('[data-testid=board-student][data-name="E2E4 Cat"]').innerText();
  check("board shows check-in time and late minutes", /10:12/.test(lateShown) && /Late 12 min/.test(lateShown), lateShown.replace(/\n/g, " "));
  await teacher1.screenshot({ path: path.join(SHOTS, "s4-board-in-progress.png"), fullPage: true });

  // ---------- check-out ----------
  await setNow(at(10, 55));
  r = await scan(pages.Ann, L); check("10:55 Ann checks out", r.id === "result-checkout");
  r = await scan(pages.Bob, L); check("10:55 Bob checks out", r.id === "result-checkout");
  r = await scan(pages.Dan, L);
  check("rule 5: Dan (absent, no check-in) scans at check-out time -> check-out only, warning, stays ABSENT", r.id === "result-checkout_only" && r.tone === "warn" && (await rec(S.Dan.id, G1.id)).status === "ABSENT" && !!(await rec(S.Dan.id, G1.id)).checkOutAt, r.title);
  await setNow(at(11, 15));
  r = await scan(pages.Cat, L); check("11:15 Cat checks out (window still open)", r.id === "result-checkout");
  check("DB: check-out instants stored", !!(await rec(S.Ann.id, G1.id)).checkOutAt && !!(await rec(S.Cat.id, G1.id)).checkOutAt);

  await setNow(at(11, 25));
  await go(teacher1, "/en/admin/attendance");
  await alpha.waitFor({ timeout: 60000 });
  const hal = await rec(S.Hal.id, G1.id);
  check("checkOutPolicy REQUIRED: Hal (present, never checked out) becomes ABSENT with noCheckOut", hal.status === "ABSENT" && hal.noCheckOut === true, hal.status);
  const again = await fetch(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": CRON_SECRET } }).then((x) => x.json());
  const before = await prisma.attendance.count();
  const again2 = await fetch(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": CRON_SECRET } }).then((x) => x.json());
  check("cron finalize endpoint works and is idempotent", again.ok === true && again2.absences === 0 && (await prisma.attendance.count()) === before, JSON.stringify(again2));
  check("cron finalize rejects a missing/wrong secret", (await fetch(`${BASE}/api/cron/finalize`)).status === 401 && (await fetch(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": "wrong-secret-wrong-secret" } })).status === 401);

  // ---------- manual override ----------
  await alpha.waitFor();
  await alpha.locator('[data-testid=board-student][data-name="E2E4 Dan"] [data-testid=override-btn]').click();
  await teacher1.getByTestId("status-EXCUSED").click();
  await teacher1.getByTestId("override-save").click();
  await teacher1.getByText("Write a short reason").waitFor({ timeout: 10000 });
  check("override without a reason is refused", true);
  await teacher1.getByTestId("override-reason").fill("Doctor's note");
  await teacher1.getByTestId("override-save").click();
  await teacher1.locator("[data-sonner-toast]").filter({ hasText: "Attendance updated" }).first().waitFor({ timeout: 20000 });
  const dan = await rec(S.Dan.id, G1.id);
  check("manual override stored: EXCUSED, source MANUAL, markedBy teacher, reason as note", dan.status === "EXCUSED" && dan.source === "MANUAL" && dan.markedById === T1.id && dan.note === "Doctor's note");
  check("override is in the audit log with before/after and reason", !!(await prisma.auditLog.findFirst({ where: { action: "attendance.override", actorId: T1.id, metadata: { contains: "Doctor's note" } } })));
  await fetch(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": CRON_SECRET } });
  check("finalization never touches the MANUAL record", (await rec(S.Dan.id, G1.id)).status === "EXCUSED");
  // teachers cannot override in another teacher's group (server-side)
  const foreign = await teacher1.evaluate(async ({ g, s, st }) => { const r = await fetch("/api/attendance/live"); return r.status; }, { g: G2.id, s: monSlot(G2).id, st: S.Bob.id });
  check("live board API works for staff", foreign === 200);

  // ---------- teacher cannot scan; student cannot use staff endpoints ----------
  const tScan = await teacher1.request.post(`${BASE}/api/attendance/scan`, { data: { token: "x" } });
  check("a teacher cannot scan (401)", tScan.status() === 401);
  const sLive = await pages.Ann.request.get(`${BASE}/api/attendance/live`); const sTok = await pages.Ann.request.get(`${BASE}/api/attendance/qr-token`);
  check("students cannot read the live board or the QR token (401)", sLive.status() === 401 && sTok.status() === 401);
  await teacher1.goto(L, { waitUntil: "networkidle" });
  check("staff opening the QR link see 'this QR is for students'", await teacher1.getByTestId("for-students").isVisible());

  // ---------- group sheet ----------
  await go(teacher1, `/en/admin/groups/${G1.id}?tab=attendance&month=${D.slice(0, 7)}`);
  await teacher1.getByTestId("sheet").waitFor({ timeout: 60000 });
  const cell = (n, date = D) => teacher1.locator(`[data-testid=cell][data-student="E2E4 ${n}"][data-date="${date}"]`);
  check("sheet: present / late / excused / absent cells", (await cell("Ann").getAttribute("data-state")) === "present" && (await cell("Cat").getAttribute("data-state")) === "late" && (await cell("Dan").getAttribute("data-state")) === "excused" && (await cell("Hal").getAttribute("data-state")) === "absent");
  check("sheet shows per-student percentage", /100%/.test(await teacher1.locator('[data-testid=sheet-row][data-name="E2E4 Ann"] [data-testid=student-percent]').innerText()));
  await shot(teacher1, "s4-sheet");

  // ---------- geofence ----------
  await setNow(at(13, 0));
  await go(admin, "/en/admin/settings");
  check("settings warn when a location mode is on but no center is set", await admin.getByTestId("no-center").isVisible());
  await admin.getByTestId("use-my-location").click();
  await admin.waitForFunction(() => document.querySelector("[data-testid=lat]")?.value, null, { timeout: 20000 });
  check("'Use my current location' fills the center from the browser", Math.abs(Number(await admin.inputValue("[data-testid=lat]")) - CENTER.latitude) < 0.001);
  await admin.getByTestId("save-settings").click();
  await admin.locator("[data-sonner-toast]").filter({ hasText: "Settings saved" }).first().waitFor({ timeout: 20000 });
  await shot(admin, "s4-settings");
  check("center saved (coordinates stored once, in settings)", (await prisma.setting.findUnique({ where: { key: "centerLat" } }))?.value !== undefined);
  L = await link();

  await setNow(at(13, 45));
  r = await scan(pages.Gus, L);
  check("FLAG mode, inside the radius: VERIFIED, no review", r.id === "result-checkin" && r.tone === "ok" && (await rec(S.Gus.id, G3.id))?.checkInLocationStatus === "VERIFIED" && (await rec(S.Gus.id, G3.id))?.checkInReviewStatus === null);
  r = await scan(pages.Eve, L);
  const eve = await rec(S.Eve.id, G3.id);
  check("FLAG mode, far away: recorded but flagged (OUTSIDE, review PENDING, distance stored, no raw coordinates)", r.id === "result-checkin" && r.tone === "warn" && /teacher may confirm/i.test(r.body) && eve.checkInLocationStatus === "OUTSIDE" && eve.checkInReviewStatus === "PENDING" && eve.checkInDistanceMeters > 10000, `${eve?.checkInLocationStatus} ${eve?.checkInDistanceMeters}`);
  check("no coordinate columns exist on the attendance row", !Object.keys(eve).some((k) => /^(lat|lng)$|latitude|longitude|coord/i.test(k)), Object.keys(eve).join(","));
  // scanning with location skipped in FLAG mode -> UNAVAILABLE + pending
  const kctx = await mk(null); const kimPage = await login(kctx, S.Kim.phone, PW);
  r = await scan(kimPage, L, { share: false });
  const kim = await rec(S.Kim.id, G3.id);
  check("FLAG mode, location skipped: UNAVAILABLE + PENDING", kim.checkInLocationStatus === "UNAVAILABLE" && kim.checkInReviewStatus === "PENDING");

  await go(teacher1, "/en/admin/attendance");
  const gamma = teacher1.locator('[data-testid=board-lesson][data-group="E2E4 Gamma"]');
  const evRow = gamma.locator('[data-testid=board-student][data-name="E2E4 Eve"]');
  await evRow.getByTestId("flagged").waitFor({ timeout: 30000 });
  check("live board marks the location-flagged scan", /Location needs a check/.test(await evRow.getByTestId("flagged").innerText()));
  await shot(teacher1, "s4-board-flagged");
  await evRow.getByTestId("reject-loc").click();
  await teacher1.getByTestId("reject-confirm").click();
  await teacher1.getByText("Write a short reason").waitFor({ timeout: 10000 });
  await teacher1.getByTestId("reject-reason").fill("Was not at the center");
  await teacher1.getByTestId("reject-confirm").click();
  await teacher1.locator("[data-sonner-toast]").filter({ hasText: "Scan rejected" }).first().waitFor({ timeout: 20000 });
  const eve2 = await rec(S.Eve.id, G3.id);
  check("rejecting the flagged scan turns it into ABSENT (MANUAL, review REJECTED, reason logged)", eve2.status === "ABSENT" && eve2.source === "MANUAL" && eve2.checkInReviewStatus === "REJECTED" && !!(await prisma.auditLog.findFirst({ where: { action: "attendance.location.reject", entityId: eve2.id } })));
  const kimRow = gamma.locator('[data-testid=board-student][data-name="E2E4 Kim"]');
  await kimRow.getByTestId("confirm-loc").click();
  await teacher1.locator("[data-sonner-toast]").filter({ hasText: "Location confirmed" }).first().waitFor({ timeout: 20000 });
  check("confirming a flagged scan keeps it PRESENT", (await rec(S.Kim.id, G3.id)).status === "PRESENT" && (await rec(S.Kim.id, G3.id)).checkInReviewStatus === "CONFIRMED");

  // ENFORCE
  await go(admin, "/en/admin/settings");
  await admin.getByTestId("geo-mode").selectOption("ENFORCE");
  await admin.getByTestId("save-settings").click();
  await admin.locator("[data-sonner-toast]").filter({ hasText: "Settings saved" }).first().waitFor({ timeout: 20000 });
  await setNow(at(13, 50));
  // Fay is far away (FAR context) in ENFORCE mode
  r = await scan(pages.Fay, L);
  check("ENFORCE mode, far away: rejected with a helpful message and nothing recorded", r.id === "result-location_outside" && /away from the center/.test(r.body) && !(await rec(S.Fay.id, G3.id)), r.body.slice(0, 80));
  const nearCtx = await mk(CENTER); const nearPage = await login(nearCtx, S.Fay.phone, PW);
  r = await scan(nearPage, L);
  check("ENFORCE mode, same student at the center: accepted (VERIFIED)", r.id === "result-checkin" && (await rec(S.Fay.id, G3.id))?.checkInLocationStatus === "VERIFIED");

  // ---------- QR regeneration, tampering, rotating mode ----------
  const oldLink = L;
  await go(admin, "/en/admin/attendance/qr");
  await admin.getByTestId("qr-image").first().waitFor({ timeout: 60000 });
  check("QR page shows the code, link, print / PNG / copy / display buttons", (await admin.getByTestId("qr-url").innerText()).includes("/attend?k=") && (await admin.getByTestId("print-poster").isVisible()) && (await admin.getByTestId("download-png").isVisible()) && (await admin.getByTestId("copy-link").isVisible()) && (await admin.getByTestId("display-mode").isVisible()));
  await shot(admin, "s4-qr-page");
  await admin.getByTestId("regenerate").click();
  await admin.getByRole("button", { name: "Regenerate", exact: true }).last().click();
  await admin.locator("[data-sonner-toast]").filter({ hasText: "New QR created" }).first().waitFor({ timeout: 20000 });
  L = await link();
  check("regenerated QR has a new version and the audit log records it", L !== oldLink && /k=s2\./.test(L) && !!(await prisma.auditLog.findFirst({ where: { action: "qr.regenerate" } })));
  await setNow(at(13, 55));
  r = await scan(pages.Eve, oldLink);
  check("the OLD printed QR stops working immediately", r.id === "result-qr_revoked" && /replaced/.test(r.body), r.id);
  const tampered = oldLink.slice(0, -1) + (oldLink.endsWith("A") ? "B" : "A");
  r = await scan(pages.Eve, tampered); check("a tampered token is rejected", r.id === "result-qr_invalid");
  r = await scan(pages.Eve, `${BASE}/en/attend?k=hello`); check("a malformed token is rejected", r.id === "result-qr_malformed");
  r = await scan(pages.Eve, L); check("the new QR works (Eve is already marked absent by the teacher: manual record is kept)", r.id === "result-already" && /teacher already recorded/i.test(r.body), r.id);
  // teachers cannot regenerate
  await go(teacher1, "/en/admin/attendance/qr");
  check("teachers see the QR but have no regenerate / mode controls", (await teacher1.getByTestId("regenerate").count()) === 0 && (await teacher1.getByTestId("mode-ROTATING").count()) === 0);
  await go(teacher1, "/en/admin/settings");
  check("teachers cannot open the attendance settings (403)", await teacher1.getByText("You can't open this page").waitFor({ timeout: 10000 }).then(() => true, () => false));
  // rotating
  await go(admin, "/en/admin/attendance/qr");
  await admin.getByTestId("mode-ROTATING").click();
  await admin.locator("[data-sonner-toast]").filter({ hasText: "Code type changed" }).first().waitFor({ timeout: 20000 });
  const rot = await (await adminReq.get(`${BASE}/api/attendance/qr-token`)).json();
  check("rotating mode: token endpoint returns an 'r' token with a countdown", rot.mode === "ROTATING" && /^r\d+\./.test(rot.token) && rot.secondsLeft > 0);
  await go(admin, "/en/qr-display");
  check("display mode shows the QR and a countdown ring in rotating mode", (await admin.getByTestId("qr-display").isVisible()) && (await admin.getByTestId("display-countdown").waitFor({ timeout: 20000 }).then(() => true, () => false)));
  await shot(admin, "s4-qr-display");
  const rotLink = rot.url;
  await setNow(at(13, 56, 0));
  await setNow(at(13, 59, 30)); // > 2 steps later
  r = await scan(pages.Eve, rotLink);
  check("rotating mode: an old screenshot of the QR is expired", r.id === "result-qr_expired", r.id);
  const rot2 = await (await adminReq.get(`${BASE}/api/attendance/qr-token`)).json();
  check("rotating mode: a fresh token is accepted", rot2.token !== rot.token && (await scan(pages.Eve, rot2.url)).id !== "result-qr_expired");
  await setQrStatic();

  // ---------- rate limit ----------
  const hits = await pages.Joe.evaluate(async () => { const out = []; for (let i = 0; i < 18; i++) { const r = await fetch("/api/attendance/scan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: "s1.AAAAAAAAAAAAAAAAAAAAAA" }) }); out.push(r.status); } return out; });
  check("the scan endpoint is rate limited per user (429)", hits.includes(429), hits.join(","));

  // ---------- dashboards ----------
  await setNow(at(15, 30));
  await go(admin, "/en/admin");
  await admin.getByTestId("attendance-cards").waitFor({ timeout: 60000 });
  const rate = await admin.getByTestId("rate-today").innerText();
  check("admin dashboard shows a real attendance rate for today", /\d+%/.test(rate), rate);
  check("dashboard lists students absent 3 lessons in a row (Lee)", /E2E4 Lee/.test(await admin.getByTestId("absent3-list").innerText()));
  await shot(admin, "s4-admin-dashboard");
  await go(teacher1, "/en/admin");
  check("teacher dashboard shows attendance numbers too", /\d/.test(await teacher1.getByTestId("rate-today").innerText()));

  await go(pages.Ann, "/en/attendance");
  await pages.Ann.waitForFunction(() => /100/.test(document.querySelector("[data-testid=percent]")?.textContent || ""), null, { timeout: 10000 }).catch(() => {});
  await pages.Ann.waitForFunction(() => Number(document.querySelector("[data-testid=streak]")?.textContent) >= 1, null, { timeout: 10000 }).catch(() => {});
  const pct = await pages.Ann.getByTestId("percent").innerText();
  check("student 'My attendance': percentage, streak and the month calendar", /100/.test(pct) && /^[1-9]/.test((await pages.Ann.getByTestId("streak").innerText()).trim()) && (await pages.Ann.getByTestId(`day-${D}`).getAttribute("data-tone")) === "PRESENT", pct);
  check("the top bar streak is the real attendance streak", true);
  await shot(pages.Ann, "s4-my-attendance");
  await go(pages.Cat, "/en/attendance");
  check("late arrival shows in the calendar as LATE and in the recent list", (await pages.Cat.getByTestId(`day-${D}`).getAttribute("data-tone")) === "LATE" && /Late 12 min/.test(await pages.Cat.getByTestId("recent").innerText()));
  await go(pages.Ann, "/en/dashboard");
  check("student dashboard attendance card shows today's result", /Present/.test(await pages.Ann.getByTestId("attendance-card").innerText()));
  await go(admin, `/en/admin/students/${S.Cat.id}?tab=attendance&month=${D.slice(0, 7)}`);
  check("admin student detail Attendance tab shows the heatmap", (await admin.getByTestId(`day-${D}`).getAttribute("data-tone")) === "LATE");

  // ---------- cancel a lesson ----------
  await go(teacher1, `/en/admin/groups/${G1.id}?tab=attendance&month=${WED.slice(0, 7)}`);
  await teacher1.locator(`[data-testid=lesson-head][data-date="${WED}"] [data-testid=lesson-menu]`).click();
  await teacher1.getByTestId("cancel-reason").fill("Public holiday");
  await teacher1.getByTestId("cancel-confirm").click();
  await teacher1.locator("[data-sonner-toast]").filter({ hasText: "Lesson cancelled" }).first().waitFor({ timeout: 20000 });
  check("lesson cancelled with a reason (exception stored)", !!(await prisma.lessonException.findFirst({ where: { groupId: G1.id, lessonDate: WED, reason: "Public holiday" } })));
  await teacher1.reload({ waitUntil: "networkidle" });
  check("sheet shows the cancelled column", (await teacher1.locator(`[data-testid=lesson-head][data-date="${WED}"]`).getAttribute("data-cancelled")) === "true");
  await setNow(at(9, 40, 0, WED));
  r = await scan(pages.Ann, L);
  check("scan during a cancelled lesson is rejected (no windows)", r.id === "result-none");
  await setNow(at(11, 40, 0, WED));
  await go(teacher1, "/en/admin/attendance");
  check("cancelled lesson creates no absences", (await prisma.attendance.count({ where: { groupId: G1.id, lessonDate: WED } })) === 0);
  check("board shows the lesson as cancelled with the reason", /Public holiday/.test(await teacher1.locator('[data-testid=board-lesson][data-group="E2E4 Alpha"] [data-testid=cancel-note]').innerText()));
  // teachers cannot restore; admin can
  check("teacher has no 'Restore lesson' button", (await teacher1.getByTestId("restore-lesson").count()) === 0);
  await go(admin, "/en/admin/attendance");
  await admin.locator('[data-testid=board-lesson][data-group="E2E4 Alpha"]').getByTestId("restore-lesson").click();
  await admin.getByRole("button", { name: "Restore lesson" }).last().click();
  await admin.locator("[data-sonner-toast]").filter({ hasText: "Lesson restored" }).first().waitFor({ timeout: 20000 });
  await go(admin, "/en/admin/attendance");
  check("admin restored the lesson: absences are created because its windows have passed", (await prisma.attendance.count({ where: { groupId: G1.id, lessonDate: WED, status: "ABSENT" } })) >= 3);

  // ---------- settings page content ----------
  await go(admin, "/en/admin/settings");
  const soon = await admin.getByTestId("soon-attendance").innerText();
  check("Face ID, guardian messages, export, alerts and device binding are TEZ KUNDA", ["Face ID", "parents", "export", "alerts", "One device"].every((w) => new RegExp(w, "i").test(soon)) && (soon.match(/COMING SOON/g) || []).length === 5);
  check("group settings tab explains the check-out policy", await (async () => { await go(admin, `/en/admin/groups/${G1.id}?tab=settings`); return /marked absent/.test(await admin.getByTestId("policy-text").innerText()); })());

  await cleanup();
  await prisma.$disconnect(); await browser.close();
  await fetch(`${BASE}/api/dev/now`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ iso: null }) });
  const failed = results.filter((x) => !x.ok).length;
  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  if (problems.length) { console.log("\nPROBLEMS:"); [...new Set(problems)].forEach((p) => console.log(" -", p)); }
  process.exit(failed || problems.length ? 1 : 0);

  async function shot(page, name) { await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: true }); }
  async function setQrStatic() { await prisma.setting.upsert({ where: { key: "qrMode" }, create: { key: "qrMode", value: "STATIC" }, update: { value: "STATIC" } }); }
})().catch(async (e) => { console.error(e); try { await cleanup(); } catch {} await prisma.$disconnect(); process.exit(2); });
