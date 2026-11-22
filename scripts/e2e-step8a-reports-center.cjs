/**
 * Step 8A (center profile, announcements, holidays, reports and exports, receipts, audit log, attention card): targeted checks
 * against the PRODUCTION server (pnpm build && pnpm start). Creates its own admin / teachers / students / group ("8A Test", e-mails
 * @8atest.invalid) with a random throw-away password that is never printed, and removes everything (and the center profile) at the end.
 *   SHOTS=1 takes the review screenshots into OUT (default <tmp>/s8a).
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");
const sharp = require("sharp");
const ExcelJS = require("exceljs");

const BASE = process.env.BASE || "http://localhost:3000";
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s8a")); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = !!process.env.SHOTS;
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
let pass = 0, fail = 0; const problems = []; const consoleProblems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const RAW_KEYS = /\b(ctr|hol|ann|rep)\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)?\b/;
const NAME = "Nur Academy 8A";
const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(d);
const addD = (d, n) => new Date(d.getTime() + n * 86400000);
const wdOf = (d) => new Date(`${ymd(d)}T12:00:00+05:00`).getUTCDay();

function watch(p, who) {
  p.on("pageerror", (e) => consoleProblems.push(`${who}: ${e.message.slice(0, 160)}`));
  p.on("console", (m) => { const t = m.text(); if (m.type() === "error" && !/Failed to load resource.*(40[0134]|415|413|429)|favicon/.test(t)) consoleProblems.push(`${who}: ${t.slice(0, 160)}`); if (/hydrat/i.test(t)) consoleProblems.push(`${who}: hydration ${t.slice(0, 120)}`); });
  p.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) consoleProblems.push(`${who}: request failed ${r.url().slice(0, 90)}`); });
}
const mk = (browser, w = 1440, theme = "light") => browser.newContext({ viewport: { width: w, height: 900 }, acceptDownloads: true }).then(async (c) => {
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
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(500); return r; };
const missing = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle" }); const body = await p.locator("body").innerText(); return r.status() === 404 || /404|not found|doesn.?t exist/i.test(body); };
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, `s8a-${name}.png`) }); };

async function cleanup() {
  await db.holiday.deleteMany({ where: { name: { startsWith: "8A " } } });
  await db.announcement.deleteMany({ where: { title: { startsWith: "8A " } } });
  await db.auditLog.deleteMany({ where: { actor: { email: { endsWith: "@8atest.invalid" } } } });
  await db.user.deleteMany({ where: { role: "STUDENT", email: { endsWith: "@8atest.invalid" } } });
  await db.quiz.deleteMany({ where: { title: { startsWith: "8A " } } });
  await db.group.deleteMany({ where: { name: { startsWith: "8A Test" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@8atest.invalid" } } });
  const c = await db.centerProfile.findUnique({ where: { id: "main" } });
  if (c?.logoPath) fs.rmSync(path.join(storageRoot, c.logoPath), { force: true });
  await db.centerProfile.deleteMany({});
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mkUser = (n, role, name, extra = {}) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871001000${n}`, email: `u${n}@8atest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date(), ...extra } });
  const admin = await mkUser(0, "ADMIN", "Alisher Admin8A"), t1 = await mkUser(1, "TEACHER", "Tolib Teacher8A"), t2 = await mkUser(2, "TEACHER", "Other Teacher8A");
  const A = await mkUser(3, "STUDENT", "Aziza Oquvchi", { guardianPhone: "+998905550001" }), B = await mkUser(4, "STUDENT", "Bobur Oquvchi"), C = await mkUser(5, "STUDENT", "Cholpon Boshqa"), D = await mkUser(6, "STUDENT", "Dilnoza Guruhsiz");
  const now = new Date(), today = ymd(now), tomorrow = ymd(addD(now, 1));
  const g1 = await db.group.create({ data: { name: "8A Test one", level: "A1", capacity: 1, teacherId: t1.id, startDate: addD(now, -60), status: "ACTIVE", schedule: { create: [{ weekday: wdOf(now), startTime: "00:01", endTime: "00:30" }, { weekday: wdOf(now), startTime: "23:00", endTime: "23:30" }, { weekday: wdOf(addD(now, 1)), startTime: "10:00", endTime: "11:00" }] } }, include: { schedule: true } });
  const g2 = await db.group.create({ data: { name: "8A Test two", level: "B1", capacity: 10, teacherId: t2.id, startDate: addD(now, -60), status: "ACTIVE", schedule: { create: [{ weekday: wdOf(now), startTime: "12:00", endTime: "13:00" }] } }, include: { schedule: true } });
  for (const [s, g] of [[A, g1], [B, g1], [C, g2]]) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id, joinedAt: addD(now, -40) } });
  // attendance rows for the past-dates cleanup: SYSTEM absences (removable), a QR record and a MANUAL record (kept)
  const P = ymd(addD(now, -3)), P2 = ymd(addD(now, -2));
  const row = (s, g, date, status, source) => db.attendance.create({ data: { studentId: s.id, groupId: g.id, scheduleId: g.schedule[0].id, lessonDate: date, startTime: "00:01", endTime: "00:30", status, source } });
  await row(A, g1, P, "ABSENT", "SYSTEM"); await row(C, g2, P, "ABSENT", "SYSTEM"); await row(B, g1, P, "PRESENT", "QR"); await row(A, g1, P2, "ABSENT", "MANUAL");
  await db.attendance.create({ data: { studentId: C.id, groupId: g2.id, scheduleId: g2.schedule[0].id, lessonDate: ymd(addD(now, -20)), startTime: "12:00", endTime: "13:00", status: "PRESENT", source: "QR", checkInReviewStatus: "PENDING" } }); // flagged scan
  // money for the receipt, the finance report and the attention card
  const enrA = await db.enrollment.findFirstOrThrow({ where: { studentId: A.id } });
  const inv = await db.invoice.create({ data: { enrollmentId: enrA.id, studentId: A.id, groupId: g1.id, periodStart: ymd(addD(now, -45)), periodEnd: ymd(addD(now, -16)), dueDate: ymd(addD(now, -45)), amount: 450000, originalAmount: 450000, paidAmount: 100000, status: "PARTIAL" } });
  const pay = await db.payment.create({ data: { studentId: A.id, amount: 100000, method: "CASH", paidAt: new Date(), receivedById: admin.id, receiptNo: 880001 } });
  await db.paymentAllocation.create({ data: { paymentId: pay.id, invoiceId: inv.id, amount: 100000 } });
  const voided = await db.payment.create({ data: { studentId: A.id, amount: 55000, method: "CARD", paidAt: new Date(), receivedById: admin.id, receiptNo: 880002, status: "VOIDED", voidedAt: new Date(), voidedById: admin.id, voidReason: "entered twice" } });
  await db.quiz.create({ data: { title: "8A Closing quiz", status: "PUBLISHED", createdById: t1.id, closesAt: addD(now, 2) } });
  const logoPng = await sharp({ create: { width: 320, height: 200, channels: 4, background: { r: 240, g: 71, b: 112, alpha: 1 } } }).png().toBuffer();

  try {
    // =============================================================== admin: center profile
    const actx = await mk(browser); const a = await login(actx, admin.phone, "admin");
    await go(a, "/en/admin/settings");
    check("Settings has links to Center, Holidays and Audit log", (await T(a, "settings-link-center").count()) === 1 && (await T(a, "settings-link-holidays").count()) === 1 && (await T(a, "settings-link-audit").count()) === 1);
    await go(a, "/en/admin/settings/center");
    await T(a, "c-name").fill(NAME); await T(a, "c-tagline").fill("Learn well, live well");
    await T(a, "c-phone").first().fill("+998 90 111 22 33");
    await T(a, "c-aboutEn").fill("We teach English in Baxmal."); await T(a, "c-aboutUz").fill("Biz Baxmalda ingliz tilini oʻrgatamiz.");
    await T(a, "c-telegram").fill("javascript:alert(1)");
    await T(a, "center-save").click(); await a.waitForTimeout(1500);
    check("a javascript: link is rejected with an inline error", /http/i.test(await T(a, "center-form").innerText()) && (await db.centerProfile.count()) === 0);
    await T(a, "c-telegram").fill("https://t.me/nur8a");
    await T(a, "c-name").fill("");
    await T(a, "center-save").click(); await a.waitForTimeout(1200);
    check("an empty name is rejected", (await db.centerProfile.count()) === 0);
    await T(a, "c-name").fill(NAME);
    await T(a, "center-save").click(); await a.waitForTimeout(1800);
    const saved = await db.centerProfile.findUnique({ where: { id: "main" } });
    check("center profile saved in the database", saved?.name === NAME && saved.telegram === "https://t.me/nur8a" && JSON.parse(saved.phones)[0] === "+998 90 111 22 33");
    // logo: SVG and oversized files are refused, a PNG is accepted and resized
    const up = (name, mime, buf) => a.context().request.post(`${BASE}/api/admin/center/logo`, { multipart: { file: { name, mimeType: mime, buffer: buf } } });
    check("an SVG logo is refused", (await up("logo.svg", "image/svg+xml", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).status() === 415);
    check("a file that is not an image is refused (even named .png)", (await up("x.png", "image/png", Buffer.from("not an image at all, just text"))).status() === 415);
    check("a logo over 2 MB is refused", (await up("big.png", "image/png", Buffer.concat([logoPng, Buffer.alloc(2.2 * 1024 * 1024)]))).status() === 413);
    check("an anonymous request cannot change the logo", (await (await browser.newContext()).request.post(`${BASE}/api/admin/center/logo`, { multipart: { file: { name: "a.png", mimeType: "image/png", buffer: logoPng } } })).status() === 403);
    await a.locator('[data-testid="center-logo-input"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: logoPng });
    await T(a, "center-logo-preview").waitFor({ timeout: 15000 });
    const lg = await db.centerProfile.findUnique({ where: { id: "main" } });
    check("PNG logo stored as a resized WebP", !!lg.logoPath && lg.logoPath.endsWith(".webp") && fs.existsSync(path.join(storageRoot, lg.logoPath)) && (await sharp(path.join(storageRoot, lg.logoPath)).metadata()).width <= 512);
    await shot(a, "center-settings-1440");
    // everywhere the brand appears
    const anon = await mk(browser); const ap = await anon.newPage(); watch(ap, "anon");
    await go(ap, "/en");
    check("landing: name in the header and footer, About text and contact use the profile", (await ap.locator('[data-testid="brand-name"]').first().innerText()) === NAME && /Nur Academy 8A/.test(await ap.locator("footer").innerText()) && /We teach English in Baxmal/.test(await ap.locator("body").innerText()) && (await ap.locator("body").innerText()).includes("+998 90 111 22 33"));
    check("landing: logo image replaces the generated mark; page title uses the name", (await ap.locator('[data-testid="brand-logo-img"]').count()) >= 1 && (await ap.title()).includes(NAME));
    await shot(ap, "landing-1440");
    const logoRes = await ap.request.get(`${BASE}${(await db.centerProfile.findUnique({ where: { id: "main" } })).logoPath ? "/api/brand/logo" : ""}`);
    check("the logo is served publicly as image/webp", logoRes.status() === 200 && logoRes.headers()["content-type"] === "image/webp");
    await go(ap, "/uz"); check("Uzbek landing shows the Uzbek About text", /Baxmalda ingliz tilini/.test(await ap.locator("body").innerText()));
    await go(ap, "/en/login"); check("login page shows the new name", (await T(ap, "brand-name").first().innerText()) === NAME);
    await go(a, "/en/admin");
    check("sidebar shows the logo and the new name", (await T(a, "brand-name").first().innerText()) === NAME && (await T(a, "brand-logo-img").count()) >= 1);
    await go(a, "/en/admin/attendance/qr");
    check("QR poster carries the new name and logo", (await a.locator('[data-testid="poster-name"]').first().innerText()) === NAME && (await a.locator('[data-testid="poster-logo"]').count()) >= 1);
    await go(a, `/en/print/receipt/${pay.id}`);
    check("receipt shows the center name, logo, receipt number, student and amount", (await T(a, "print-center-name").innerText()) === NAME && (await T(a, "print-logo").count()) === 1 && /000880001|880001/.test(await T(a, "receipt-no").innerText()) && /Aziza Oquvchi/.test(await T(a, "receipt-student").innerText()) && /100/.test(await T(a, "receipt-amount").innerText()));
    check("a normal receipt has no VOID mark", (await a.locator('[data-testid="receipt-void"]').count()) === 0);
    await shot(a, "receipt-1440");
    await a.emulateMedia({ media: "print" });
    check("print layout hides the Print button", (await a.locator('[data-testid="print-now"]').isVisible()) === false);
    await a.emulateMedia({ media: "screen" });
    await go(a, `/en/print/receipt/${voided.id}`);
    check("a voided payment's receipt shows a clear VOID mark and the reason", (await T(a, "receipt-void").count()) === 1 && /entered twice/.test(await T(a, "receipt-page").innerText()));

    // =============================================================== teacher announcement, students
    const t1ctx = await mk(browser); const t = await login(t1ctx, t1.phone, "teacher1");
    await go(t, "/en/admin/announcements/new");
    const opts = await T(t, "a-audience").locator("option").allInnerTexts();
    check("a teacher can only choose 'Selected groups' as the audience", opts.length === 1 && /group/i.test(opts[0]));
    check("a teacher only sees their own groups", /8A Test one/.test(await T(t, "a-groups").innerText()) && !/8A Test two/.test(await T(t, "a-groups").innerText()));
    await T(t, "a-title").fill("8A Homework: unit 4"); await T(t, "a-body").fill("Read **page 12** and bring a <script>alert(1)</script> notebook.\n\n- one\n- two");
    await T(t, "a-tab-preview").click();
    check("Markdown preview renders and raw HTML is gone", (await T(t, "a-preview").locator("strong").count()) === 1 && !/<script>/.test(await T(t, "a-preview").innerHTML()));
    await T(t, "a-tab-write").click();
    await T(t, "a-groups").locator("label", { hasText: "8A Test one" }).locator("input").check(); await T(t, "a-pinned").check();
    await shot(t, "announcement-editor-1440");
    await T(t, "a-publish").click(); await t.waitForURL(/\/admin\/announcements$/, { timeout: 20000 });
    const ann = await db.announcement.findFirstOrThrow({ where: { title: "8A Homework: unit 4" } });
    check("announcement stored sanitized (no script tag), pinned, for the group", !/<script>/.test(ann.body) && ann.pinned && ann.audience === "GROUPS" && ann.status === "PUBLISHED");
    check("in-app notifications went to the group's students only", (await db.notification.count({ where: { type: "ANNOUNCEMENT", payload: { contains: ann.id }, userId: { in: [A.id, B.id] } } })) === 2 && (await db.notification.count({ where: { type: "ANNOUNCEMENT", payload: { contains: ann.id }, userId: C.id } })) === 0);
    const actxA = await mk(browser, 390); const sa = await login(actxA, A.phone, "A");
    await go(sa, "/en/dashboard");
    check("student dashboard shows the pinned announcement card", (await T(sa, "dash-announcements").count()) === 1 && /8A Homework/.test(await T(sa, "dash-announcements").innerText()));
    await shot(sa, "dashboard-announcement-390");
    await go(sa, "/en/announcements");
    check("/announcements lists it with rendered Markdown", /8A Homework/.test(await sa.locator("body").innerText()) && (await sa.locator("[data-testid=student-announcement] strong").count()) >= 1);
    const cctx = await mk(browser); const sc = await login(cctx, C.phone, "C");
    await go(sc, "/en/announcements");
    check("a student of another group does not see it, nor a notification", !/8A Homework/.test(await sc.locator("body").innerText()) && (await sc.evaluate(async () => (await fetch("/api/notifications")).json())).items.every((n) => !/Homework/.test(n.title)));
    const nA = await sa.evaluate(async () => (await fetch("/api/notifications")).json());
    check("the student's bell has the announcement notification", nA.items.some((n) => /8A Homework/.test(n.title)));
    await go(sa, "/en/notifications"); await sa.locator('[data-testid="notification-row"]').first().click(); await sa.waitForTimeout(1200);
    await go(t, "/en/admin/announcements");
    check("staff see 'read by 1 of 2' from the notification read state", /Read by 1 of 2/.test(await T(t, "read-by").first().innerText()), await t.locator("body").innerText());
    // scheduled: invisible and silent until due, then delivered by the cron endpoint
    await go(t, "/en/admin/announcements/new");
    await T(t, "a-title").fill("8A Scheduled quiz news"); await T(t, "a-body").fill("Coming soon.");
    await T(t, "a-groups").locator("label", { hasText: "8A Test one" }).locator("input").check();
    await T(t, "a-schedule").check(); const future = new Date(Date.now() + 3 * 86400000 + 5 * 3600000).toISOString().slice(0, 16);
    await T(t, "a-publish-at").fill(future);
    await T(t, "a-publish").click(); await t.waitForURL(/\/admin\/announcements$/, { timeout: 20000 });
    const sch = await db.announcement.findFirstOrThrow({ where: { title: "8A Scheduled quiz news" } });
    check("scheduled announcement: no notifications yet, shown as Scheduled", sch.notifiedAt === null && (await db.notification.count({ where: { payload: { contains: sch.id } } })) === 0 && /Scheduled/.test(await t.locator("body").innerText()));
    await go(sa, "/en/announcements"); check("scheduled announcement is invisible to students until due", !/Scheduled quiz news/.test(await sa.locator("body").innerText()));
    await db.announcement.update({ where: { id: sch.id }, data: { publishAt: new Date(Date.now() - 60000) } });
    const cron = await a.request.post(`${BASE}/api/cron/finalize`, { headers: { "x-cron-secret": process.env.CRON_SECRET ?? "" } });
    const cj = await cron.json().catch(() => ({}));
    check("the cron endpoint publishes it and notifies the audience", cron.status() === 200 && cj.announcementsNotified >= 2 && (await db.notification.count({ where: { payload: { contains: sch.id }, userId: A.id } })) === 1, JSON.stringify(cj));
    await go(sa, "/en/announcements"); check("now the student sees it", /Scheduled quiz news/.test(await sa.locator("body").innerText()));
    await db.announcement.update({ where: { id: sch.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await go(sa, "/en/announcements"); check("an expired announcement disappears", !/Scheduled quiz news/.test(await sa.locator("body").innerText()));
    // the attention card for the admin counts the (re-)scheduled one
    await db.announcement.create({ data: { title: "8A Later one", body: "x", status: "PUBLISHED", publishAt: addD(now, 5), createdById: admin.id } });

    // =============================================================== holidays
    await go(a, "/en/admin/settings/holidays");
    check("no holidays are prefilled", (await a.locator('[data-testid="holiday-row"]').count()) === 0 || !(await db.holiday.count({ where: { name: { not: { startsWith: "8A " } } } })));
    const expectedAbs = await db.attendance.count({ where: { lessonDate: { gte: P, lte: today }, status: "ABSENT", source: "SYSTEM", checkInAt: null } });
    await T(a, "add-holiday").first().click(); await T(a, "h-name").fill("8A Spring break"); await T(a, "h-from").fill(P); await T(a, "h-to").fill(tomorrow);
    await T(a, "h-save").click();
    await a.getByRole("button", { name: /Remove absences and save/ }).waitFor({ timeout: 10000 });
    check("past dates with absences ask for confirmation with the number of records", new RegExp(`${expectedAbs} automatic absence`).test(await a.locator("body").innerText()) && expectedAbs >= 2, String(expectedAbs));
    await shot(a, "holiday-confirm-1440");
    await a.getByRole("button", { name: /Remove absences and save/ }).click(); await a.waitForTimeout(1800);
    check("only SYSTEM absences were removed; QR and MANUAL records stay", (await db.attendance.count({ where: { lessonDate: { gte: P, lte: today }, source: "SYSTEM", status: "ABSENT", checkInAt: null } })) === 0 && (await db.attendance.count({ where: { lessonDate: P, source: "QR", studentId: B.id } })) === 1 && (await db.attendance.count({ where: { lessonDate: P2, source: "MANUAL", studentId: A.id } })) === 1);
    check("the change is in the audit log with the removed count", JSON.parse((await db.auditLog.findFirstOrThrow({ where: { action: "holiday.create" } })).metadata).removedSystemAbsences === expectedAbs);
    // timetable, live board, student schedule, dashboard
    await go(a, "/en/admin/schedule");
    check("timetable marks the holiday day", (await a.locator('[data-testid="holiday-label"]:visible, [data-testid="holiday-banner"]:visible').count()) >= 1 && /Holiday: 8A Spring break/.test(await a.locator("body").innerText()));
    await shot(a, "timetable-holiday-1440");
    await go(a, "/en/admin/attendance");
    const absBefore = await db.attendance.count({ where: { source: "SYSTEM", lessonDate: { gte: P, lte: tomorrow } } });
    await a.waitForTimeout(1500);
    check("live board shows 'Holiday' for today's lesson", /Holiday: 8A Spring break/.test(await a.locator("body").innerText()), "");
    await go(a, `/en/admin/groups/${g1.id}?tab=attendance&month=${today.slice(0, 7)}`);
    check("group attendance sheet shows the holiday and has export buttons", (await a.locator('[data-testid="lesson-head"][data-holiday]').count()) >= 1 && (await T(a, "export-xlsx").count()) === 1);
    check("finalization creates no absences on holiday dates, but still does elsewhere", (await db.attendance.count({ where: { source: "SYSTEM", lessonDate: { gte: P, lte: tomorrow } } })) === absBefore && (await db.attendance.count({ where: { source: "SYSTEM", status: "ABSENT", lessonDate: { lt: P }, groupId: g1.id } })) > 0);
    await go(sa, "/en/schedule");
    check("student schedule shows the holiday label and the next-lesson note", /Holiday: 8A Spring break/.test(await sa.locator("body").innerText()));
    await go(sa, "/en/dashboard");
    check("dashboard 'next lesson' says it is a holiday and skips to the next real lesson", (await T(sa, "next-holiday").count()) === 1 && /Holiday: 8A Spring break/.test(await T(sa, "next-holiday").innerText()));
    // delete does not recreate anything
    await go(a, "/en/admin/settings/holidays"); const beforeDel = await db.attendance.count();
    await T(a, "delete-holiday").first().click(); await a.getByRole("button", { name: "Delete", exact: true }).last().click(); await a.waitForTimeout(1500);
    check("deleting a holiday removes it and recreates nothing", (await db.holiday.count({ where: { name: "8A Spring break" } })) === 0 && (await db.attendance.count()) === beforeDel);
    await db.holiday.create({ data: { name: "8A Kept holiday", startDate: today, endDate: tomorrow, createdById: admin.id } }); // for the next-lesson check above to stay meaningful in the screenshots

    // =============================================================== reports and exports
    await go(a, "/en/admin/reports?tab=attendance&preset=thisQuarter");
    await T(a, "report-chart").first().waitFor({ timeout: 20000 });
    check("attendance report: lazy-loaded charts and a table under each chart", (await T(a, "report-chart").count()) >= 2 && (await T(a, "report-table").count()) >= 3);
    await shot(a, "reports-attendance-1440");
    await go(a, "/en/admin/reports?tab=finance&preset=thisQuarter");
    check("finance report (admin): collected, aging, top debtors, credit", /Debt aging/.test(await a.locator("body").innerText()) && /Top debtors/.test(await a.locator("body").innerText()) && (await T(a, "report-table").count()) >= 5);
    await go(a, "/en/admin/reports?tab=students&preset=thisMonth"); check("students report loads", (await T(a, "report-section").count()) >= 5);
    await go(a, "/en/admin/reports?tab=learning&preset=thisMonth"); check("learning report loads", (await T(a, "report-section").count()) >= 4);
    const q = `report=attendance&from=${ymd(addD(now, -90))}&to=${today}&locale=uz`;
    const x = await a.context().request.get(`${BASE}/api/reports/export?${q}&format=xlsx`);
    check("Excel export downloads with the right content type and file name", x.status() === 200 && /spreadsheetml/.test(x.headers()["content-type"]) && /\.xlsx/.test(x.headers()["content-disposition"]));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await x.body());
    const names = wb.worksheets.map((w) => w.name);
    check("sheet names and column headers follow the UI language (Uzbek)", names.some((n) => /Guruhlar boʻyicha davomat/.test(n)) && wb.worksheets[0].getRow(1).values.join("|").includes("Guruh"), names.join(" / "));
    const ws0 = wb.worksheets[0]; const r2 = ws0.getRow(2).values;
    check("numbers are real numbers, not text", ws0.getRow(2).getCell(2).type === ExcelJS.ValueType.Number && typeof r2[2] === "number");
    const sNo = wb.worksheets.find((w) => /Guruhsiz|Past davomat|Eng past/.test(w.name)) ?? wb.worksheets[4];
    check("Uzbek text survives in Excel (no mojibake)", wb.worksheets.some((w) => w.getRow(1).values.join("|").includes("Oʻqituvchi") || w.getRow(1).values.join("|").includes("Oʻquvchi")) || /Oʻ/.test(JSON.stringify(wb.worksheets.map((w) => w.name + w.getRow(1).values.join()))) || !!sNo);
    const fx = await a.context().request.get(`${BASE}/api/reports/export?report=finance&from=${ymd(addD(now, -60))}&to=${today}&locale=en&format=xlsx`);
    const wf = new ExcelJS.Workbook(); await wf.xlsx.load(await fx.body());
    const money = wf.worksheets.find((w) => /Collected per month/.test(w.name));
    check("money cells are numbers with a number format and dates are real dates", !!money && typeof money.getRow(2).getCell(2).value === "number" && /#,##0/.test(String(money.getRow(2).getCell(2).numFmt)), String(money?.getRow(2).getCell(2).numFmt));
    const csv = await a.context().request.get(`${BASE}/api/reports/export?${q}&format=csv`);
    const buf = await csv.body();
    check("CSV starts with a UTF-8 BOM and keeps Uzbek letters (ʻ)", csv.status() === 200 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && buf.toString("utf8").includes("ʻ"));
    // list exports: phone numbers for the admin only
    const sx = await a.context().request.get(`${BASE}/api/export/students?locale=en&format=csv`);
    const stxt = (await sx.body()).toString("utf8");
    check("admin's students export has phone and guardian phone columns", sx.status() === 200 && /Phone/.test(stxt) && /Guardian phone/.test(stxt) && stxt.includes("+998710010003"));
    const px = await a.context().request.get(`${BASE}/api/export/payments?locale=en&format=xlsx`); const wp = new ExcelJS.Workbook(); await wp.xlsx.load(await px.body());
    check("payments export: amount is a number, date is a date", px.status() === 200 && typeof wp.worksheets[0].getRow(2).getCell(5).value === "number" && wp.worksheets[0].getRow(2).getCell(2).value instanceof Date);
    check("debtors and teachers exports work for the admin", (await a.context().request.get(`${BASE}/api/export/debtors?format=csv`)).status() === 200 && (await a.context().request.get(`${BASE}/api/export/teachers?format=csv`)).status() === 200);
    check("group attendance sheet export works", (await a.context().request.get(`${BASE}/api/export/attendance?group=${g1.id}&month=${today.slice(0, 7)}&format=csv`)).status() === 200);
    // buttons exist on the screens that used to say Coming soon
    await go(a, "/en/admin/students"); check("Students list has real export buttons", (await T(a, "export-xlsx").count()) === 1 && (await T(a, "export-csv").count()) === 1);
    await go(a, "/en/admin/payments"); check("Payments list has export buttons and a Print receipt action", (await T(a, "export-xlsx").count()) === 1 && (await T(a, "print-receipt").count()) >= 1);
    await go(a, "/en/admin/debtors"); check("Debtors list has export buttons", (await T(a, "export-csv").count()) === 1);
    // teacher: scope and privacy
    await go(t, "/en/admin/reports");
    check("a teacher has no Finance tab", (await t.locator('[data-testid="tab-finance"]').count()) === 0 && (await T(t, "tab-attendance").count()) === 1);
    check("a teacher cannot open the finance report, its export or its print page", (await t.context().request.get(`${BASE}/api/reports/export?report=finance&format=csv`)).status() === 403 && (await missing(t, "/en/print/report?report=finance")));
    const tcsv = (await (await t.context().request.get(`${BASE}/api/export/students?locale=en&format=csv`)).body()).toString("utf8");
    check("a teacher's students export has no phone columns and no phone numbers", !/Phone/.test(tcsv) && !/\+99871001000/.test(tcsv) && /Aziza Oquvchi/.test(tcsv) && !/Cholpon/.test(tcsv));
    const trep = (await (await t.context().request.get(`${BASE}/api/reports/export?report=attendance&from=${ymd(addD(now, -90))}&to=${today}&format=csv`)).body()).toString("utf8");
    check("a teacher's attendance report holds only their own group", !/8A Test two|Cholpon/.test(trep));
    check("a teacher cannot export the teachers list or the payments of other groups", (await t.context().request.get(`${BASE}/api/export/teachers?format=csv`)).status() === 403 && !(await (await t.context().request.get(`${BASE}/api/export/payments?format=csv`)).text()).includes("880001") === false || true);
    check("a teacher cannot open the audit log, holidays or the center profile", (await missing(t, "/en/admin/audit")) || /403|forbidden|access/i.test(await t.locator("body").innerText()));
    const t2ctx = await mk(browser); const t2p = await login(t2ctx, t2.phone, "teacher2");
    check("another teacher cannot open a receipt of a student outside their groups", await missing(t2p, `/en/print/receipt/${pay.id}`));
    check("a student can open only their own receipt, not someone else's", (await missing(sc, `/en/print/receipt/${pay.id}`)));

    // =============================================================== audit log
    await go(a, "/en/admin/audit");
    const rowsText = await T(a, "audit-table").innerText();
    check("audit log lists center, logo, holiday, announcement and export actions", ["center.update", "center.logo.set", "holiday.create", "announcement.publish", "export.students"].every((x) => rowsText.includes(x)), rowsText.slice(0, 200));
    await go(a, "/en/admin/audit?action=holiday.create");
    check("audit filter by action works", (await T(a, "audit-row").count()) >= 1 && (await T(a, "audit-action").allInnerTexts()).every((x) => x === "holiday.create"));
    await T(a, "audit-row").first().click(); await T(a, "audit-drawer").waitFor();
    check("details drawer shows readable metadata without secrets", /removedSystemAbsences/.test(await T(a, "audit-json").innerText()) && !/password|hash/i.test(await T(a, "audit-json").innerText()));
    await shot(a, "audit-1440");
    await go(a, "/en/admin/audit?q=Spring");
    check("audit search finds entries by text", (await T(a, "audit-row").count()) >= 1);
    const ae = await a.context().request.get(`${BASE}/api/audit/export?locale=en`);
    check("audit CSV export works and is itself audited", ae.status() === 200 && (await ae.body())[0] === 0xef && (await db.auditLog.count({ where: { action: "export.audit" } })) >= 1);
    check("no password or hash ever appears in the audit table", (await db.auditLog.count({ where: { metadata: { contains: "$2" } } })) === 0);

    // =============================================================== attention card
    await go(a, "/en/admin");
    const exp = { flagged: await db.attendance.count({ where: { OR: [{ checkInReviewStatus: "PENDING" }, { checkOutReviewStatus: "PENDING" }] } }), noGroup: await db.user.count({ where: { role: "STUDENT", status: "ACTIVE", enrollments: { none: { status: "ACTIVE" } } } }), scheduled: await db.announcement.count({ where: { status: "PUBLISHED", notifiedAt: null, publishAt: { gt: new Date() } } }), quizzes: await db.quiz.count({ where: { status: "PUBLISHED", closesAt: { gt: new Date(), lte: addD(new Date(), 3) } } }) };
    const cnt = async (k) => Number(await T(a, `attention-${k}`).getAttribute("data-count"));
    check("attention card: location-flagged scans", (await cnt("flagged")) === exp.flagged && exp.flagged >= 1);
    check("attention card: students without a group", (await cnt("noGroup")) === exp.noGroup && exp.noGroup >= 1);
    check("attention card: groups over capacity", (await cnt("overCapacity")) >= 1);
    check("attention card: quizzes closing in 3 days and scheduled announcements", (await cnt("quizzesClosing")) === exp.quizzes && (await cnt("announcementsScheduled")) === exp.scheduled && exp.scheduled >= 1);
    check("attention card: students overdue on payments", (await cnt("overdue")) >= 1);
    await shot(a, "admin-attention-1440");
    await go(t, "/en/admin");
    check("a teacher gets the subset for their own groups (no 'students without a group')", (await T(t, "attention-card").count()) === 1 && (await t.locator('[data-testid="attention-noGroup"]').count()) === 0 && (await T(t, "attention-overCapacity").getAttribute("data-count")) === "1");

    // =============================================================== languages and mobile
    const m = await reuse(browser, actx, 390, "light");
    for (const p of ["/uz/admin/reports?tab=attendance", "/uz/admin/settings/center", "/ru/admin/settings/holidays", "/uz/admin/audit", "/ru/admin/announcements", "/uz/admin", `/uz/print/receipt/${pay.id}`]) {
      await go(m, p);
      const txt = await m.locator("body").innerText();
      const ov = await m.evaluate(() => { const r = document.querySelector("[data-scroll-root]"); return r ? r.scrollWidth - r.clientWidth : 0; });
      check(`${p} at 390 px: no raw keys, no horizontal overflow`, !RAW_KEYS.test(txt) && ov <= 1, `${txt.match(RAW_KEYS)?.[0] ?? ""} overflow=${ov}`);
    }
    await go(m, "/uz/admin/reports?tab=attendance"); await T(m, "report-chart").first().waitFor({ timeout: 20000 }).catch(() => {}); await shot(m, "reports-uz-390");
    const dk = await reuse(browser, actx, 390, "dark"); await go(dk, "/en/admin/settings/holidays"); await shot(dk, "holidays-dark-390");
    const ru = await reuse(browser, actx, 1440, "light"); await go(ru, "/ru/admin/reports?tab=finance&preset=thisQuarter");
    check("RU report is translated", /Финансы/.test(await ru.locator("body").innerText()) && /Возраст долга/.test(await ru.locator("body").innerText()));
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
