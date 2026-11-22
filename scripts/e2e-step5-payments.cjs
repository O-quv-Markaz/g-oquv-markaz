/**
 * Step 5 / B: payments and debtors, end to end (DEV server: it drives the fake clock; it creates and removes its own fixtures).
 *   E2E_ADMIN_PHONE, E2E_ADMIN_PASSWORD, DEMO_SEED_PASSWORD (demo teachers +998777000001 / +998777000002 exist), CRON_SECRET in .env
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright");
try { process.loadEnvFile(path.join(__dirname, "..", ".env")); } catch { /* optional */ }
const { PrismaClient } = require("@prisma/client");
const bcrypt = require("bcryptjs");

const BASE = process.env.BASE || "http://localhost:3000";
const SHOTS = path.resolve(process.env.SHOTS || path.join(os.tmpdir(), "s5"));
fs.mkdirSync(SHOTS, { recursive: true });
const ADMIN = { phone: process.env.E2E_ADMIN_PHONE, pw: process.env.E2E_ADMIN_PASSWORD };
const PW = process.env.DEMO_SEED_PASSWORD;
const T1 = "+998777000001", T2 = "+998777000002";
const NOW = "2026-12-10T10:00:00+05:00"; // the frozen server clock: Thu 10 Dec 2026, Tashkent
const db = new PrismaClient();
let pass = 0, fail = 0; const problems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " — " + extra : "")); console.log("FAIL ", m, extra); } };
const at = (d) => new Date(`${d}T09:00:00+05:00`);
const money = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const digitsOf = (s) => (s || "").replace(/\D/g, "");

async function setClock(iso) { const r = await fetch(`${BASE}/api/dev/now`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ iso }) }); if (!r.ok) throw new Error("fake clock unavailable (dev server only)"); }
async function login(ctx, phone, pw) {
  const p = await ctx.newPage(); watch(p, phone);
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", pw); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}
const consoleProblems = [];
function watch(p, who) {
  // the app scrolls smoothly; Playwright's repeated scroll-into-view would restart that animation forever
  p.context().addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { const st = document.createElement("style"); st.textContent = "[data-scroll-root]{scroll-behavior:auto!important}"; document.head.appendChild(st); }); }).catch(() => {});
  p.on("pageerror", (e) => consoleProblems.push(`${who}: ${e.message}`));
  p.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource.*(404|403)/.test(m.text())) consoleProblems.push(`${who}: ${m.text().slice(0, 160)}`); });
  p.on("requestfailed", (r) => { if (!/_next\/static|\.hot-update|rsc=/.test(r.url()) && !/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) consoleProblems.push(`${who}: request failed ${r.url().slice(0, 100)}`); });
}
let cur = null;
const go = async (p, url) => { cur = p; await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(700); };
// responsive pages render a mobile card list AND a desktop table with the same test ids: always target the visible one
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const rowFor = (p, name, id = "debtor-row") => T(p, id).filter({ hasText: name }).first();
const shot = async (p, name) => { await p.waitForTimeout(500); await p.screenshot({ path: path.join(SHOTS, `pay-${name}.png`) }); };

async function fixtures() {
  await db.user.deleteMany({ where: { email: { endsWith: "@paytest.invalid" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "PayTest" } } });
  const [t1, t2] = await Promise.all([db.user.findUnique({ where: { phone: T1 } }), db.user.findUnique({ where: { phone: T2 } })]);
  if (!t1 || !t2) throw new Error("demo teachers missing: run pnpm db:seed:demo");
  const hash = await bcrypt.hash(PW, 10);
  const mkGroup = (name, teacherId) => db.group.create({ data: { name, teacherId, monthlyFee: 450_000, startDate: at("2026-10-01"), status: "ACTIVE" } });
  const [gA, gB] = [await mkGroup("PayTest Alpha group", t1.id), await mkGroup("PayTest Beta group", t2.id)];
  const mk = async (n, name, group, joined, extra = {}) => {
    const u = await db.user.create({ data: { role: "STUDENT", fullName: name, nameSearch: name.toLowerCase(), phone: `+99871000010${n}`, guardianPhone: `+99871000020${n}`, email: `s${n}@paytest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date(), status: "ACTIVE" } });
    await db.enrollment.create({ data: { studentId: u.id, groupId: group.id, joinedAt: at(joined), ...extra } });
    return u;
  };
  const S1 = await mk(1, "Anvar PayTest", gA, "2026-11-05");   // two overdue invoices (Nov 5, Dec 5)
  const S2 = await mk(2, "Barno PayTest", gA, "2026-12-12");   // due in 2 days
  const S3 = await mk(3, "Camila PayTest", gA, "2026-12-01");  // one overdue invoice, will pay in full
  const S4 = await mk(4, "Dilshod PayTest", gB, "2026-11-20"); // other teacher's group
  return { gA, gB, t1, t2, S1, S2, S3, S4 };
}
async function cleanup() {
  await db.user.deleteMany({ where: { email: { endsWith: "@paytest.invalid" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "PayTest" } } });
  await db.setting.deleteMany({ where: { key: "teachersCanRecordPayments" } });
}

(async () => {
  const browser = await chromium.launch();
  const mkctx = (w = 1440) => browser.newContext({ viewport: { width: w, height: 900 } });
  const F = await fixtures();
  await setClock(NOW);
  try {
    const actx = await mkctx(); const admin = await login(actx, ADMIN.phone, ADMIN.pw);

    // ---------- invoices generated, statuses, debtors buckets ----------
    await go(admin, "/en/admin/debtors");
    const inv = await db.invoice.findMany({ where: { studentId: { in: [F.S1.id, F.S2.id, F.S3.id, F.S4.id] } }, orderBy: [{ studentId: "asc" }, { periodStart: "asc" }] });
    const bySt = (id) => inv.filter((i) => i.studentId === id).map((i) => i.periodStart);
    check("invoices generated lazily: S1 has Nov 5 + Dec 5, S2 Dec 12, S3 Dec 1, S4 Nov 20 + Dec 20 not yet", JSON.stringify(bySt(F.S1.id)) === '["2026-11-05","2026-12-05"]' && JSON.stringify(bySt(F.S2.id)) === '["2026-12-12"]' && JSON.stringify(bySt(F.S3.id)) === '["2026-12-01"]' && JSON.stringify(bySt(F.S4.id)) === '["2026-11-20"]', JSON.stringify(inv.map((i) => [i.studentId.slice(-4), i.periodStart])));
    check("invoice amount is a snapshot of the group fee", inv.every((i) => i.amount === 450_000 && i.originalAmount === 450_000 && i.dueDate === i.periodStart));
    check("Overdue tab lists S1, S3, S4 but not S2", (await rowFor(admin, "Anvar PayTest").count()) === 1 && (await rowFor(admin, "Camila PayTest").count()) === 1 && (await rowFor(admin, "Dilshod PayTest").count()) === 1 && (await rowFor(admin, "Barno PayTest").count()) === 0);
    check("S1 owes 900 000 for two invoices", (await rowFor(admin, "Anvar PayTest").innerText()).includes(money(900_000)), await rowFor(admin, "Anvar PayTest").innerText());
    check("days overdue shown", /days overdue/.test(await rowFor(admin, "Anvar PayTest").innerText()));
    check("phone is a tap-to-call link and guardian phone is shown", (await T(rowFor(admin, "Anvar PayTest"), "call-link").first().getAttribute("href")) === "tel:+998710000101" && (await T(rowFor(admin, "Anvar PayTest"), "call-link").count()) === 2);
    check("reminder buttons carry TEZ KUNDA", (await T(admin, "remind-soon").innerText()).toUpperCase().includes("COMING SOON"));
    await shot(admin, "debtors-overdue");
    await T(admin, "bucket-dueSoon").click(); await admin.waitForTimeout(1500);
    check("Due soon tab: S2 only (among fixtures)", (await rowFor(admin, "Barno PayTest").count()) === 1 && (await rowFor(admin, "Anvar PayTest").count()) === 0);
    check("S2 shows days left", /in 2 days/.test(await rowFor(admin, "Barno PayTest").innerText()), await rowFor(admin, "Barno PayTest").innerText());
    await shot(admin, "debtors-duesoon");

    // ---------- full payment from the debtors row (quick button + preview + success animation) ----------
    await T(admin, "bucket-overdue").click(); await admin.waitForTimeout(1200);
    await T(rowFor(admin, "Camila PayTest"), "debtor-pay").click();
    await T(admin, "record-form").waitFor();
    check("modal opens with the student preselected", (await T(admin, "pay-student").innerText()).includes("Camila PayTest"));
    await T(admin, "pay-full").click();
    check("'Pay full due' fills 450 000", digitsOf(await T(admin, "pay-amount").inputValue()) === "450000");
    check("preview says paid in full", /paid in full/.test(await T(admin, "pay-preview").innerText()));
    await T(admin, "method-CARD").click();
    await shot(admin, "record-modal");
    // double click safety
    await T(admin, "pay-submit").dblclick();
    await T(admin, "pay-success").waitFor({ timeout: 20000 });
    const rno = await T(admin, "receipt-no").innerText();
    check("success screen with a receipt number", /Receipt/.test(rno), rno);
    check("double click created exactly one payment", (await db.payment.count({ where: { studentId: F.S3.id } })) === 1);
    await shot(admin, "record-success");
    await T(admin, "pay-close").click(); await admin.waitForTimeout(1200);
    await go(admin, "/en/admin/debtors");
    check("S3 left the Overdue tab", (await rowFor(admin, "Camila PayTest").count()) === 0);
    await T(admin, "bucket-paidMonth").click(); await admin.waitForTimeout(1500);
    check("S3 is in 'Paid this month'", (await rowFor(admin, "Camila PayTest").count()) === 1);

    // ---------- partial payment from the Payments page (search + preview) ----------
    await go(admin, "/en/admin/payments");
    await T(admin, "record-payment").click();
    await T(admin, "pay-search").fill("Anvar");
    await T(admin, "pay-hit").first().waitFor();
    check("search hit shows balance", (await T(admin, "pay-hit").first().innerText()).includes(money(900_000)));
    await T(admin, "pay-hit").first().click();
    await T(admin, "pay-amount").fill("300000");
    check("preview: partly paid, oldest invoice first", /partly paid/.test(await T(admin, "pay-preview").innerText()));
    await T(admin, "pay-note").fill("first part");
    await T(admin, "pay-submit").click(); await T(admin, "pay-success").waitFor({ timeout: 20000 });
    await T(admin, "pay-close").click(); await admin.waitForTimeout(800);
    check("payments list shows the new payment with totals", (await T(admin, "pay-row").filter({ hasText: "Anvar PayTest" }).count()) >= 1 && digitsOf(await T(admin, "total-collected").innerText()) === String((await db.payment.aggregate({ where: { status: "ACTIVE" }, _sum: { amount: true } }))._sum.amount), await T(admin, "total-collected").innerText());
    const i1 = await db.invoice.findMany({ where: { studentId: F.S1.id }, orderBy: { periodStart: "asc" } });
    check("allocation went to the OLDEST invoice (stored paidAmount/status in sync)", i1[0].paidAmount === 300_000 && i1[0].status === "PARTIAL" && i1[1].paidAmount === 0 && i1[1].status === "UNPAID", JSON.stringify(i1.map((i) => [i.paidAmount, i.status])));

    // ---------- prepayment for several months leaves credit ----------
    await go(admin, `/en/admin/students/${F.S2.id}?tab=payments`);
    await T(admin, "record-payment").click(); await T(admin, "record-form").waitFor();
    await T(admin, "pay-amount").fill("1000000");
    check("prepayment preview shows credit left", /Left as credit/.test(await T(admin, "pay-preview").innerText()));
    await T(admin, "pay-submit").click(); await T(admin, "pay-success").waitFor({ timeout: 20000 });
    await T(admin, "pay-close").click(); await admin.waitForTimeout(1500);
    check("student tab: balance 0 and credit 550 000", (await T(admin, "stu-balance").innerText()).startsWith("0") && (await T(admin, "stu-credit").innerText()).includes(money(550_000)), `${await T(admin, "stu-balance").innerText()} / ${await T(admin, "stu-credit").innerText()}`);
    check("invoice chip PAID", (await T(admin, "chip-PAID").count()) >= 1);
    await shot(admin, "student-payments-tab");

    // ---------- advance the clock: the credit is applied automatically to the next invoice ----------
    await setClock("2027-01-08T10:00:00+05:00");
    await go(admin, `/en/admin/students/${F.S2.id}?tab=payments`);
    check("credit auto-applied to the next generated invoice (Jan 12 invoice partly paid by the credit)", (await db.invoice.findFirst({ where: { studentId: F.S2.id, periodStart: { gt: "2026-12-12" } } }))?.paidAmount === 450_000 || (await db.invoice.findMany({ where: { studentId: F.S2.id } })).reduce((x, i) => x + i.paidAmount, 0) === 1_000_000, JSON.stringify((await db.invoice.findMany({ where: { studentId: F.S2.id } })).map((i) => [i.periodStart, i.paidAmount])));
    await setClock(NOW);

    // ---------- void (reason mandatory, never deleted) and adjust ----------
    await go(admin, "/en/admin/payments");
    const pr = T(admin, "pay-row").filter({ hasText: "Anvar PayTest" }).first();
    await T(pr, "void-payment").click();
    await T(admin, "void-confirm").click(); await admin.waitForTimeout(800);
    check("void without a reason is refused", (await db.payment.count({ where: { studentId: F.S1.id, status: "VOIDED" } })) === 0);
    await T(admin, "void-reason").fill("entered by mistake");
    await T(admin, "void-confirm").click(); await admin.waitForTimeout(2000);
    const voided = await db.payment.findFirst({ where: { studentId: F.S1.id } });
    check("payment kept with status VOIDED + reason + who", voided?.status === "VOIDED" && voided.voidReason === "entered by mistake" && !!voided.voidedById);
    check("allocation reversed: S1 owes 900 000 again", (await db.invoice.findMany({ where: { studentId: F.S1.id } })).every((i) => i.paidAmount === 0 && i.status === "UNPAID"));
    check("audit entries for record and void", (await db.auditLog.count({ where: { entityId: voided.id, action: { in: ["payment.record", "payment.void"] } } })) === 2);
    await go(admin, "/en/admin/payments?status=VOIDED");
    check("status filter shows the voided payment only", (await T(admin, "pay-row").count()) >= 1 && (await T(admin, "pay-row").filter({ hasText: "Camila PayTest" }).count()) === 0);
    await go(admin, "/en/admin/payments?method=CARD");
    check("method filter: the card payment of S3 only", (await T(admin, "pay-row").filter({ hasText: "Camila PayTest" }).count()) >= 1 && (await T(admin, "pay-row").filter({ hasText: "Anvar PayTest" }).count()) === 0);
    await go(admin, `/en/admin/payments?from=2026-12-11`);
    check("date filter (from tomorrow) is empty", (await T(admin, "pay-row").count()) === 0);
    await go(admin, `/en/admin/students/${F.S1.id}?tab=payments`);
    await T(admin, "adjust-invoice").first().click();
    await T(admin, "adjust-amount").fill("400000"); await T(admin, "adjust-save").click(); await admin.waitForTimeout(900);
    check("adjust without a reason is refused", (await db.invoice.findFirst({ where: { studentId: F.S1.id }, orderBy: { periodStart: "desc" } })).amount === 450_000);
    await T(admin, "adjust-reason").fill("joined mid-month"); await T(admin, "adjust-save").click(); await admin.waitForTimeout(2000);
    const adj = await db.invoice.findFirst({ where: { studentId: F.S1.id }, orderBy: { periodStart: "desc" } }); // the UI lists the newest invoice first
    check("invoice adjusted, original kept, reason stored, audited", adj.amount === 400_000 && adj.originalAmount === 450_000 && adj.adjustReason === "joined mid-month" && (await db.auditLog.count({ where: { entityId: adj.id, action: "invoice.adjust" } })) === 1);
    check("later fee change does not touch old invoices", (await (async () => { await db.group.update({ where: { id: F.gA.id }, data: { monthlyFee: 500_000 } }); const r = (await db.invoice.findMany({ where: { groupId: F.gA.id } })).every((i) => i.originalAmount === 450_000); await db.group.update({ where: { id: F.gA.id }, data: { monthlyFee: 450_000 } }); return r; })()));

    // ---------- group tab and dashboard ----------
    await go(admin, `/en/admin/groups/${F.gA.id}?tab=payments`);
    check("group tab shows 'x / y paid' and expected vs collected", /\d+ \/ \d+ paid/.test(await T(admin, "grp-progress").innerText()) && (await T(admin, "grp-collected").innerText()).length > 0, await T(admin, "grp-progress").innerText());
    await shot(admin, "group-payments-tab");
    await go(admin, "/en/admin");
    await T(admin, "billing-chart").waitFor({ timeout: 30000 });
    check("admin dashboard: real billing cards + lazy chart (no demo cards)", (await T(admin, "billing-cards").count()) === 1 && (await T(admin, "demo-cards").count()) === 0 && (await T(admin, "bill-debtors").innerText()).length > 0);
    await shot(admin, "admin-dashboard");

    // ---------- cron endpoint ----------
    const cron = async () => (await fetch(`${BASE}/api/cron/billing`, { method: "POST", headers: { "x-cron-secret": process.env.CRON_SECRET } })).json();
    const c1 = await cron(), c2 = await cron();
    check("cron/billing is protected and idempotent", (await fetch(`${BASE}/api/cron/billing`, { method: "POST" })).status === 401 && c2.created === 0 && c2.ok === true, JSON.stringify([c1, c2]));

    // ---------- teacher restrictions ----------
    const tctx = await mkctx(); const teacher = await login(tctx, T1, PW);
    await go(teacher, "/en/admin/debtors");
    check("teacher sees own group's debtors only (S1 yes, S4 no)", (await rowFor(teacher, "Anvar PayTest").count()) === 1 && (await rowFor(teacher, "Dilshod PayTest").count()) === 0);
    check("teacher totals only count own groups", (await T(teacher, "val-totalDebt").innerText()).length > 0 && !(await T(teacher, "val-totalDebt").innerText()).includes("22 "));
    await go(teacher, "/en/admin/payments");
    check("teacher sees payments of own students only, no void buttons", (await T(teacher, "pay-row").filter({ hasText: "Dilshod PayTest" }).count()) === 0 && (await T(teacher, "void-payment").count()) === 0);
    await T(teacher, "record-payment").click();
    await T(teacher, "pay-search").fill("Dilshod PayTest"); await teacher.waitForTimeout(1500);
    check("teacher cannot find a student of another teacher's group", (await T(teacher, "pay-hit").count()) === 0);
    await T(teacher, "pay-search").fill("Camila"); await T(teacher, "pay-hit").first().waitFor(); await T(teacher, "pay-hit").first().click();
    await T(teacher, "pay-amount").fill("1000"); await T(teacher, "pay-submit").click(); await T(teacher, "pay-success").waitFor({ timeout: 20000 });
    check("teacher records a payment for an own student", (await db.payment.findFirst({ where: { studentId: F.S3.id, amount: 1000 } }))?.receivedById === F.t1.id);
    await T(teacher, "pay-close").click();
    await go(teacher, `/en/admin/students/${F.S4.id}`);
    check("teacher cannot open another teacher's student", (await teacher.getByText("You can't open this page").count()) === 1);
    await go(teacher, `/en/admin/students/${F.S1.id}?tab=payments`);
    check("teacher sees payment status, but no adjust / void", (await T(teacher, "student-payments").count()) === 1 && (await T(teacher, "adjust-invoice").count()) === 0 && (await T(teacher, "void-payment").count()) === 0);
    await go(teacher, "/en/admin");
    check("teacher dashboard shows billing cards", (await T(teacher, "billing-cards").count()) === 1);
    await go(teacher, "/en/admin/settings");
    check("teacher cannot open payment settings", (await teacher.getByText("You can't open this page").count()) === 1);
    // admin switches recording off for teachers
    await go(admin, "/en/admin/settings");
    await T(admin, "teachers-can-record").uncheck(); await T(admin, "billing-settings-form").getByRole("button", { name: "Save billing settings" }).click(); await admin.waitForTimeout(1500);
    await go(teacher, "/en/admin/payments");
    check("setting off: teacher sees the notice and no record button", (await T(teacher, "record-off").count()) === 1 && (await T(teacher, "record-payment").count()) === 0);
    await go(teacher, "/en/admin/debtors");
    check("setting off: no record buttons on the debtors page", (await T(teacher, "debtor-pay").count()) === 0);
    await go(admin, "/en/admin/settings");
    await T(admin, "teachers-can-record").check(); await T(admin, "billing-settings-form").getByRole("button", { name: "Save billing settings" }).click(); await admin.waitForTimeout(1200);

    // ---------- student view; overdue never blocks ----------
    const sctx = await mkctx(); const student = await login(sctx, "+998710000101", PW);
    await go(student, "/en/dashboard");
    check("student dashboard: polite banner + payment card", (await T(student, "pay-banner").count()) === 1 && (await T(student, "pay-card").count()) === 1);
    const banner = await T(student, "pay-banner").innerText();
    check("banner is polite (no scary words) and has the amount", !/(debt|late fee|penalt|shame|fine)/i.test(banner) && banner.includes("450"), banner);
    await shot(student, "student-dashboard");
    await go(student, "/en/payments");
    check("My payments: next payment, balance, invoices", (await T(student, "next-amount").innerText()).length > 0 && (await T(student, "my-invoices").count()) === 1 && (await T(student, "my-balance").innerText()).includes("850"), await T(student, "my-balance").innerText());
    check("online payment button is TEZ KUNDA", (await T(student, "my-payments").innerText()).toUpperCase().includes("COMING SOON"));
    await shot(student, "student-payments");
    for (const u of ["/en/scan", "/en/attendance", "/en/schedule", "/en/profile"]) { const r = await student.goto(`${BASE}${u}`, { waitUntil: "networkidle" }); check(`overdue student can still open ${u}`, r.status() === 200); }
    const scan = (await student.context().request.post(`${BASE}/api/attendance/scan`, { data: { token: "x" } })).status();
    check("overdue student is not blocked at the scan API (400/422 for a bad token, never 402/403)", scan !== 402 && scan !== 403, String(scan));
    await go(student, "/en/admin/payments");
    check("student cannot open admin payments (403)", (await student.getByText("You can't open this page").count()) === 1);
    const sres = await student.evaluate(async (id) => (await fetch(`/en/admin/students/${id}?tab=payments`)).status, F.S3.id);
    check("student cannot read another student's money", sres === 403, String(sres));

    // ---------- other languages and widths: no missing keys, no overflow ----------
    for (const loc of ["uz", "ru"]) for (const w of [360, 768, 1024, 1440]) {
      await admin.setViewportSize({ width: w, height: 900 });
      const p = admin;
      for (const u of ["/admin/payments", "/admin/debtors", `/admin/students/${F.S1.id}?tab=payments`, "/admin"]) {
        await go(p, `/${loc}${u}`);
        const m = await p.evaluate(() => ({ x: document.documentElement.scrollWidth - innerWidth, sx: (document.querySelector("[data-scroll-root]")?.scrollWidth ?? 0) - (document.querySelector("[data-scroll-root]")?.clientWidth ?? 0), txt: document.body.innerText }));
        check(`${loc} ${w} ${u.split("?")[0]}: no overflow, no raw translation keys`, m.x <= 0 && m.sx <= 0 && !/\bpay\.[a-z]+\.|\bbilling\.[a-z]+/i.test(m.txt), JSON.stringify({ x: m.x, sx: m.sx }));
      }
      if (w === 360 || w === 1024) { await go(p, `/${loc}/admin/debtors`); await shot(p, `debtors-${loc}-${w}`); }
    }
  } finally {
    await setClock(null).catch(() => {});
    await cleanup();
    await db.$disconnect();
  }
  check("no console errors, page errors or failed requests", consoleProblems.length === 0, consoleProblems.slice(0, 5).join(" | "));
  await browser.close();
  console.log(`\n${pass} checks passed, ${fail} failed`);
  if (problems.length) { console.log("PROBLEMS:"); problems.forEach((p) => console.log(" - " + p)); }
  process.exit(fail ? 1 : 0);
})().catch(async (e) => { console.error(e); if (cur) await cur.screenshot({ path: path.join(SHOTS, "pay-FAILURE.png") }).catch(() => {}); await setClock(null).catch(() => {}); await cleanup().catch(() => {}); process.exit(2); });
