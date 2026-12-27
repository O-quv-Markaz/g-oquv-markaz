/**
 * Stage 4 (parents): end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * Creates its own users / group ("PAR Test", e-mails @partest.invalid) with a random throw-away password that is never printed; removes everything at the end.
 */
const crypto = require("node:crypto");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE || "http://localhost:3000";
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const NEWPW = crypto.randomBytes(12).toString("base64url") + "bB2";
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400); return r; };
const missing = async (p, url) => { const r = await go(p, url); const body = await p.locator("body").innerText(); return r.status() === 404 || /404|not found|doesn.?t exist|couldn.?t find/i.test(body); };
const RAW = /\b(par|hw|tg)\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)+\b/;
async function login(browser, phone, pw = PW, w = 390) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", pw); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return { ctx, p };
}
async function cleanup() {
  const mails = { endsWith: "@partest.invalid" };
  await db.submission.deleteMany({ where: { student: { email: mails } } });
  await db.assignment.deleteMany({ where: { title: { startsWith: "PAR Test" } } });
  await db.notification.deleteMany({ where: { user: { email: mails } } }).catch(() => {});
  await db.outbox.deleteMany({ where: { dedupeKey: { contains: "partest" } } }).catch(() => {});
  const mine = (await db.user.findMany({ where: { OR: [{ email: mails }, { phone: { in: ["+998710009101", "+998710009102"] } }] }, select: { id: true } })).map((u) => u.id);
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: mine } }, { entityId: { in: mine } }] } });
  await db.group.deleteMany({ where: { name: { startsWith: "PAR Test" } } });
  await db.user.deleteMany({ where: { OR: [{ email: mails }, { phone: { in: ["+998710009101", "+998710009102"] } }] } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mk = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000900${n}`, email: `u${n}@partest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date() } });
  const admin = await mk(0, "ADMIN", "Admin ParTest"), teacher = await mk(1, "TEACHER", "Tolib ParTeacher");
  const A = await mk(2, "STUDENT", "Aziza ParKid"), B = await mk(3, "STUDENT", "Bobur ParKid"), C = await mk(4, "STUDENT", "Cholpon ParOutsider");
  const g = await db.group.create({ data: { name: "PAR Test G1", level: "B1", teacherId: teacher.id, capacity: 10, monthlyFee: 100000, startDate: new Date() } });
  for (const s of [A, B, C]) await db.enrollment.create({ data: { studentId: s.id, groupId: g.id } });
  const hw = await db.assignment.create({ data: { title: "PAR Test: essay", description: "Write 5 sentences", groupId: g.id, createdById: teacher.id, status: "PUBLISHED", publishedAt: new Date(), dueAt: new Date(Date.now() + 86_400_000), maxScore: 20 } });
  const PHONE = "+998710009101", PHONE2 = "+998710009102";

  // ---- admin adds a parent from the student page
  const AD = await login(browser, admin.phone, PW, 1280);
  let p = AD.p;
  await go(p, `/en/admin/students/${A.id}`);
  check("admin: parents section is on the student page", await T(p, "parents-empty").count() === 1);
  await T(p, "add-parent").click();
  await p.fill("#pa-name", "Akbar ParFather"); await p.fill("#pa-phone", PHONE); await p.selectOption("#pa-rel", "FATHER");
  await T(p, "save-parent").click();
  await p.locator('[data-testid="temp-password"]').waitFor({ timeout: 20000 });
  const temp = (await p.locator('[data-testid="temp-password"]').innerText()).trim();
  check("temporary password is shown once", temp.length >= 8);
  await p.waitForTimeout(800); await T(p, "temp-close").click({ force: true });
  await p.waitForTimeout(800);
  check("the parent now appears in the list", (await T(p, "parents-list").innerText()).includes("Akbar ParFather"));
  // the same phone for a second child goes to the same account
  await go(p, `/en/admin/students/${B.id}`);
  await T(p, "add-parent").click();
  await p.fill("#pa-name", "Someone Else"); await p.fill("#pa-phone", PHONE); await T(p, "save-parent").click();
  await p.waitForTimeout(1500);
  check("second child: no new password dialog (same account)", await p.locator('[data-testid="temp-password"]').count() === 0);
  check("only one account for the phone", (await db.user.count({ where: { phone: PHONE } })) === 1 && (await db.parentStudent.count({ where: { parent: { phone: PHONE }, status: "ACTIVE" } })) === 2);
  // a teacher's phone is refused
  await T(p, "add-parent").click();
  await p.fill("#pa-name", "Not Parent"); await p.fill("#pa-phone", teacher.phone); await T(p, "save-parent").click();
  await T(p, "parent-error").waitFor({ timeout: 10000 });
  check("a phone of a non-parent is refused", true);
  await p.keyboard.press("Escape");

  // ---- the parent: forced password change, then the cabinet
  const pr = await login(browser, PHONE, temp);
  const P = pr.p;
  check("parent is sent to /set-password first", P.url().includes("/set-password"), P.url());
  const f = P.locator('input[autocomplete="new-password"]');
  await f.nth(0).fill(NEWPW); await f.nth(1).fill(NEWPW); await P.click("button[type=submit]");
  await P.waitForURL((u) => u.pathname.includes("/parent"), { timeout: 30000 });
  check("after the change the parent lands in /parent", P.url().includes("/parent"), P.url());
  await go(P, "/en/parent");
  check("two children are listed", await T(P, "children-list").count() === 1 && (await P.locator('[data-testid^="child-card-"]').count()) === 2);
  await go(P, `/en/parent/${A.id}`);
  check("child page opens with the overview", await T(P, "ov-att").count() === 1 && await T(P, "ov-debt").count() === 1);
  check("child switcher shows both children", (await P.locator('[data-testid^="child-"]:visible').count()) >= 2);
  for (const tab of ["schedule", "attendance", "homework", "progress", "payments", "announcements"]) {
    const r = await go(P, `/en/parent/${A.id}?tab=${tab}`);
    check(`tab ${tab} renders without errors`, r.status() < 400 && !RAW.test(await P.locator("body").innerText()));
  }
  await go(P, `/en/parent/${A.id}?tab=payments`);
  check("payments: debt yes/no is shown", await T(P, "par-debt").count() === 1);
  await go(P, `/en/parent/${A.id}?tab=homework`);
  await P.locator('[data-testid="hw-card"]').first().click();
  await P.waitForURL(/\/homework\//, { timeout: 20000 });
  check("homework detail opens read-only (no submit form)", await T(P, "hw-view").count() === 1 && await T(P, "hw-form").count() === 0 && await T(P, "hw-submit").count() === 0);
  // mobile layout: no horizontal scroll
  await go(P, `/en/parent/${A.id}`);
  check("mobile: no horizontal scroll", await P.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  // foreign child and other areas
  check("a foreign child is 404", await missing(P, `/en/parent/${C.id}`));
  check("a foreign child's homework is 404", await missing(P, `/en/parent/${C.id}/homework/${hw.id}`));
  const res = await P.request.get(`${BASE}/en/admin`, { maxRedirects: 0 });
  check("admin area is forbidden for a parent", res.status() === 403 || res.status() >= 300);
  const res2 = await P.request.get(`${BASE}/en/homework`, { maxRedirects: 0 });
  check("student area is forbidden for a parent", res2.status() === 403 || res2.status() >= 300);
  check("a student cannot open the parent area", await (async () => { const s = await login(browser, A.phone); const r = await s.p.request.get(`${BASE}/en/parent/${A.id}`, { maxRedirects: 0 }); await s.ctx.close(); return r.status() === 403 || r.status() >= 300; })());
  // write attempts: the homework action refuses a parent
  const wr = await P.request.post(`${BASE}/api/homework/upload?scope=submission`, { data: "x", headers: { "content-type": "application/octet-stream" } });
  check("parent cannot upload homework files", wr.status() >= 400);
  const nb = await go(P, "/en/parent/notifications");
  check("notifications page opens", nb.status() < 400 && !RAW.test(await P.locator("body").innerText()));
  await go(P, "/en/parent/notifications/settings");
  check("notification settings open", !RAW.test(await P.locator("body").innerText()));
  await go(P, "/en/parent/profile");
  check("parent profile opens", !RAW.test(await P.locator("body").innerText()));

  // ---- disconnect: the child disappears, history stays
  await go(AD.p, `/en/admin/students/${B.id}`);
  const row = await db.parentStudent.findFirst({ where: { studentId: B.id, parent: { phone: PHONE } } });
  await T(AD.p, `off-${row.id}`).click();
  await AD.p.locator("button:has-text('Disconnect')").last().click();
  await AD.p.waitForTimeout(1500);
  const after = await db.parentStudent.findUnique({ where: { id: row.id } });
  check("disconnect keeps the row as history", after.status === "DISCONNECTED" && !!after.disconnectedAt);
  check("disconnect is audited", (await db.auditLog.count({ where: { action: "parent.unlink", entityId: B.id } })) === 1);
  check("the disconnected child is now 404 for the parent", await missing(P, `/en/parent/${B.id}`));
  await go(P, "/en/parent");
  check("the parent now has one child (opens directly)", P.url().includes(`/parent/${A.id}`), P.url());

  // ---- teacher visibility (setting default: can see) and a student sees no parents
  const TE = await login(browser, teacher.phone, PW, 1280);
  await go(TE.p, `/en/admin/students/${A.id}`);
  check("teacher sees the parents list of own group's student, no admin buttons", await T(TE.p, "parents-list").count() === 1 && await T(TE.p, "add-parent").count() === 0);

  await browser.close();
  await cleanup();
  await db.$disconnect();
  console.log(`\n${pass} passed, ${fail} failed`);
  if (problems.length) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error(e); try { await cleanup(); } catch { /* ignore */ } process.exit(1); });
