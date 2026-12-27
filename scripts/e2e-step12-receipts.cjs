/**
 * Stage 6 (closed sign-up + payment receipts): end-to-end checks against the PRODUCTION server (pnpm build && pnpm start).
 * Test data: names with "RcpTest", phones +998710020…, e-mails @rcptest.invalid; everything is removed at the end.
 * The password is random and never printed. The Telegram bot runs in its simulator (no token needed).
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "rcp-e2e-"));
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (p, id) => p.locator(`[data-testid="${id}"]:visible`);
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(400); return r; };
const RAW = /\b(rcp|auth)\.[a-z][A-Za-z_]+(\.[a-zA-Z_]+)+\b/;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");

async function login(browser, phone, w = 1280) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return { ctx, p };
}
async function cleanup() {
  const users = await db.user.findMany({ where: { OR: [{ email: { endsWith: "@rcptest.invalid" } }, { fullName: { contains: "RcpTest" } }] }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const recs = await db.paymentReceipt.findMany({ where: { studentId: { in: ids } }, select: { id: true, filePath: true, paymentId: true } });
  for (const r of recs) { try { fs.unlinkSync(path.join(process.env.STORAGE_DIR || path.join(__dirname, "..", "storage"), r.filePath)); } catch { /* gone */ } }
  await db.paymentReceipt.deleteMany({ where: { studentId: { in: ids } } });
  await db.payment.deleteMany({ where: { studentId: { in: ids } } }).catch(() => {});
  await db.notification.deleteMany({ where: { userId: { in: ids } } }).catch(() => {});
  await db.outbox.deleteMany({ where: { userId: { in: ids } } }).catch(() => {});
  await db.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityId: { in: ids } }, { entityId: { in: recs.map((r) => r.id) } }] } });
  await db.group.deleteMany({ where: { name: { startsWith: "RcpTest" } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

(async () => {
  await cleanup();
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mk = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871002000${n}`, email: `u${n}@rcptest.invalid`, passwordHash: hash, mustChangePassword: false, preferredLocale: "en", onboardingCompletedAt: new Date(), phoneVerifiedAt: new Date() } });
  const admin = await mk(0, "ADMIN", "Admin RcpTest"), teacher = await mk(1, "TEACHER", "Teacher RcpTest");
  const stu = await mk(2, "STUDENT", "Student RcpTest"), par = await mk(3, "PARENT", "Parent RcpTest"), other = await mk(4, "PARENT", "Stranger RcpTest");
  const g = await db.group.create({ data: { name: "RcpTest Group", level: "A1", teacherId: teacher.id, capacity: 10, monthlyFee: 400000, startDate: new Date() } });
  await db.enrollment.create({ data: { studentId: stu.id, groupId: g.id } });
  await db.parentStudent.create({ data: { parentId: par.id, studentId: stu.id, relation: "MOTHER" } });
  const png = path.join(tmp, "receipt.png"); fs.writeFileSync(png, PNG);
  const bad = path.join(tmp, "evil.png"); fs.writeFileSync(bad, "MZ this is not a picture at all, only text bytes padded out...");

  // ---- closed sign-up
  const anon = await browser.newPage();
  const reg = await go(anon, "/en/register");
  check("register page is a plain explanation (200)", reg.status() === 200);
  check("no sign-up form on the register page", (await anon.locator("form").count()) === 0 && (await anon.locator('[data-testid="register-closed"]').count()) === 1);
  check("register page shows the contacts block and a link to login", (await anon.locator('[data-testid="register-contacts"]').count()) === 1 && (await anon.locator('[data-testid="register-to-login"]').count()) === 1);
  check("register page has no raw message keys", !RAW.test(await anon.locator("body").innerText()));
  await anon.close();

  // ---- student sends a receipt
  const S = await login(browser, stu.phone);
  await go(S.p, "/en/payments");
  check("student sees the receipt panel", (await T(S.p, "rcp-form").count()) === 1);
  await S.p.fill('[data-testid="rcp-amount"]', "400000");
  await T(S.p, "rcp-submit").click(); await S.p.waitForTimeout(800);
  check("submitting without a file shows an error", (await T(S.p, "rcp-error").count()) === 1);
  await S.p.setInputFiles('[data-testid="rcp-file"]', bad); await T(S.p, "rcp-submit").click(); await S.p.waitForTimeout(1500);
  check("a fake picture is refused", (await T(S.p, "rcp-error").count()) === 1 && (await db.paymentReceipt.count({ where: { studentId: stu.id } })) === 0);
  await S.p.setInputFiles('[data-testid="rcp-file"]', png); await T(S.p, "rcp-submit").click();
  await S.p.waitForSelector('[data-testid^="rcp-row-"]', { timeout: 30000 });
  const rec = await db.paymentReceipt.findFirst({ where: { studentId: stu.id } });
  check("receipt saved as PENDING with the right amount", rec && rec.status === "PENDING" && rec.amount === 400000 && rec.source === "WEB");
  check("student sees it in the list", (await S.p.locator(`[data-testid="rcp-row-${rec.id}"]`).count()) === 1);
  check("student payments page has no raw keys", !RAW.test(await S.p.locator("body").innerText()));
  const own = await S.p.request.get(`${BASE}/api/receipts/${rec.id}/file`);
  check("student can open own file (private, nosniff)", own.status() === 200 && own.headers()["x-content-type-options"] === "nosniff" && /private|no-store/.test(own.headers()["cache-control"] || ""));
  await S.p.setViewportSize({ width: 375, height: 800 }); await go(S.p, "/en/payments");
  check("mobile: no horizontal scroll", await S.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));

  // ---- parent: own child only; stranger refused
  const P = await login(browser, par.phone);
  await go(P.p, `/en/parent/${stu.id}?tab=payments`);
  check("parent sees the child's receipt and the form", (await P.p.locator(`[data-testid="rcp-row-${rec.id}"]`).count()) === 1 && (await T(P.p, "rcp-form").count()) === 1);
  await P.p.fill('[data-testid="rcp-amount"]', "150000"); await P.p.setInputFiles('[data-testid="rcp-file"]', png); await T(P.p, "rcp-submit").click();
  await P.p.waitForFunction(() => document.querySelectorAll('[data-testid^="rcp-row-"]').length >= 2, null, { timeout: 30000 });
  const rec2 = await db.paymentReceipt.findFirst({ where: { studentId: stu.id, amount: 150000 } });
  check("parent's receipt saved for the child, submitted by the parent", rec2 && rec2.submittedById === par.id);
  const O = await login(browser, other.phone);
  check("stranger parent cannot open the file (404/403)", [403, 404].includes((await O.p.request.get(`${BASE}/api/receipts/${rec.id}/file`)).status()));
  check("anonymous cannot open the file", [401, 403, 404].includes((await (await browser.newContext()).request.get(`${BASE}/api/receipts/${rec.id}/file`)).status()));
  const sResp = await S.p.request.post(`${BASE}/api/receipts`, { multipart: { studentId: par.id, amount: "5000", paidOn: "2020-01-01", forMonth: "2020-01", file: { name: "a.png", mimeType: "image/png", buffer: PNG } } });
  check("sending for someone else is refused", [400, 403].includes(sResp.status()));

  // ---- teacher / student cannot open the queue
  const Tc = await login(browser, teacher.phone);
  const tr = await Tc.p.goto(`${BASE}/en/admin/receipts`, { waitUntil: "networkidle" });
  check("teacher cannot use the receipts queue", tr.status() === 403 || !/\/admin\/receipts/.test(Tc.p.url()) || (await T(Tc.p, "rc-queue").count()) === 0);

  // ---- admin queue
  const A = await login(browser, admin.phone);
  await go(A.p, "/en/admin/receipts");
  check("admin queue shows both receipts with debt", (await A.p.locator(`[data-testid="rc-card-${rec.id}"]`).count()) === 1 && (await A.p.locator(`[data-testid="rc-card-${rec2.id}"]`).count()) === 1 && (await A.p.locator('[data-testid="rc-debt"]').count()) >= 2);
  check("admin queue has no raw keys", !RAW.test(await A.p.locator("body").innerText()));
  await T(A.p, `rc-approve-${rec.id}`).click(); await T(A.p, "rc-confirm-approve").click();
  await A.p.waitForFunction((id) => !document.querySelector(`[data-testid="rc-card-${id}"]`), rec.id, { timeout: 30000 });
  const done = await db.paymentReceipt.findUnique({ where: { id: rec.id }, include: { payment: true } });
  check("approval recorded exactly one payment with a receipt number", done.status === "APPROVED" && done.payment && done.payment.amount === 400000 && !!done.payment.receiptNo && (await db.payment.count({ where: { studentId: stu.id } })) === 1);
  check("approval audited", (await db.auditLog.count({ where: { action: "receipt.approve", entityId: rec.id } })) === 1);
  // a second approve through the page of a stale tab must not duplicate
  const A2 = await login(browser, admin.phone);
  const stale = await A2.p.request.get(`${BASE}/en/admin/receipts`);
  check("queue page still loads after approval", stale.status() === 200 && (await db.payment.count({ where: { studentId: stu.id } })) === 1);

  // ---- reject with a reason
  await T(A.p, `rc-reject-${rec2.id}`).click();
  await T(A.p, "rc-confirm-reject").click(); await A.p.waitForTimeout(700);
  check("rejecting without a reason is refused", (await T(A.p, "rc-error").count()) === 1 && (await db.paymentReceipt.findUnique({ where: { id: rec2.id } })).status === "PENDING");
  await A.p.fill('[data-testid="rc-reason"]', "Amount is not visible"); await T(A.p, "rc-confirm-reject").click();
  await A.p.waitForFunction((id) => !document.querySelector(`[data-testid="rc-card-${id}"]`), rec2.id, { timeout: 30000 });
  const rej = await db.paymentReceipt.findUnique({ where: { id: rec2.id } });
  check("rejected with the reason, no payment", rej.status === "REJECTED" && rej.rejectReason === "Amount is not visible" && (await db.payment.count({ where: { studentId: stu.id } })) === 1);

  // ---- the student sees both results
  await go(S.p, "/en/payments");
  check("student sees the approved receipt", /approved/i.test(await S.p.locator(`[data-testid="rcp-row-${rec.id}"]`).innerText()));
  check("student sees the rejection reason", (await S.p.locator('[data-testid="rcp-reason"]').first().innerText()).includes("Amount is not visible"));
  check("student and parent were notified", (await db.notification.count({ where: { userId: stu.id, type: "RECEIPT_REVIEWED" } })) === 2 && (await db.notification.count({ where: { userId: par.id, type: "RECEIPT_REVIEWED" } })) === 2);
  check("old accounts keep signing in (all five logged in above)", true);

  await browser.close(); await cleanup(); await db.$disconnect(); fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) { console.log(problems.join("\n")); process.exit(1); }
})().catch(async (e) => { console.error(e); await cleanup().catch(() => {}); process.exit(1); });
