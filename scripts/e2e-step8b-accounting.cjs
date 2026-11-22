/**
 * Step 8B (expenses, teacher payroll, profit and loss) against the PRODUCTION server (pnpm build && pnpm start). Creates its own admin /
 * teachers / student / group (e-mails @8btest.invalid) with a random throw-away password that is never printed and removes everything
 * (expenses, receipts, statements, audit rows) at the end. The center name is changed once to prove the landing page cache revalidates, then restored.
 *   SHOTS=1 takes the review screenshots into OUT (default <tmp>/s8b).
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
const OUT = path.resolve(process.env.OUT || path.join(os.tmpdir(), "s8b")); fs.mkdirSync(OUT, { recursive: true });
const SHOTS = !!process.env.SHOTS;
const PW = crypto.randomBytes(12).toString("base64url") + "aA1";
const db = new PrismaClient();
const storageRoot = path.resolve(process.env.STORAGE_DIR ?? path.join(__dirname, "..", "storage"));
let pass = 0, fail = 0; const problems = []; const consoleProblems = [];
const check = (m, c, extra = "") => { if (c) { pass++; console.log("PASS ", m); } else { fail++; problems.push(m + (extra ? " - " + extra : "")); console.log("FAIL ", m, extra); } };
const T = (ctx, id) => ctx.locator(`[data-testid="${id}"]:visible`);
const RAW_KEYS = /\b(acc|rep)\.[a-z][A-Za-z_]+(\.[a-z][A-Za-z_]+)?\b/;
const ymd = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent" }).format(d);
const num = (s) => Number(String(s).replace(/[^\d−-]/g, "").replace("−", "-"));
const now = new Date(), today = ymd(now);
const cur = today.slice(0, 7);
const PM = (() => { const [y, m] = cur.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; })();
const CENTER = "Acc Center 8B";

function watch(p, who) {
  p.on("pageerror", (e) => consoleProblems.push(`${who}: ${e.message.slice(0, 160)}`));
  p.on("console", (m) => { const t = m.text(); if (m.type() === "error" && !/Failed to load resource.*(40[0134]|415|413|429)|favicon/.test(t)) consoleProblems.push(`${who}: ${t.slice(0, 160)}`); if (/hydrat/i.test(t)) consoleProblems.push(`${who}: hydration ${t.slice(0, 100)}`); });
  p.on("requestfailed", (r) => { if (!/ERR_ABORTED/.test(r.failure()?.errorText ?? "")) consoleProblems.push(`${who}: request failed ${r.url().slice(0, 90)}`); });
}
const mk = (browser, w = 1440, theme = "light") => browser.newContext({ viewport: { width: w, height: 900 }, acceptDownloads: true }).then(async (c) => { await c.addInitScript((t) => localStorage.setItem("theme", t), theme); return c; });
async function login(ctx, phone, who) {
  const p = await ctx.newPage(); watch(p, who);
  await p.goto(`${BASE}/en/login`, { waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  await p.fill("#identifier", phone); await p.fill("input[name=password]", PW); await p.click("button[type=submit]");
  await p.waitForURL((u) => !u.pathname.endsWith("/login"), { timeout: 120000 });
  return p;
}
async function reuse(browser, from, w, theme) { const c = await browser.newContext({ viewport: { width: w, height: 900 }, storageState: await from.storageState() }); await c.addInitScript((t) => localStorage.setItem("theme", t), theme); const p = await c.newPage(); watch(p, "clone"); return p; }
const go = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(500); return r; };
const forbiddenPage = async (p, url) => { await p.goto(`${BASE}${url}`, { waitUntil: "networkidle" }); await p.waitForTimeout(300); return /\/403/.test(p.url()) || /not allowed|403|permission/i.test(await p.locator("body").innerText()); };
const missing = async (p, url) => { const r = await p.goto(`${BASE}${url}`, { waitUntil: "networkidle" }); const body = await p.locator("body").innerText(); return r.status() === 404 || /404|not found|doesn.?t exist/i.test(body); };
const shot = async (p, name) => { if (!SHOTS) return; await p.waitForTimeout(900); await p.screenshot({ path: path.join(OUT, `s8b-${name}.png`) }); };
let originalCenter = null;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: "@8btest.invalid" } }, select: { id: true } }); const ids = users.map((u) => u.id);
  const exps = await db.expense.findMany({ where: { OR: [{ payee: { startsWith: "E2E" } }, { createdById: { in: ids } }] }, select: { attachmentPath: true } });
  for (const e of exps) if (e.attachmentPath) fs.rmSync(path.join(storageRoot, e.attachmentPath), { force: true });
  await db.expense.deleteMany({ where: { OR: [{ payee: { startsWith: "E2E" } }, { createdById: { in: ids } }] } });
  await db.payrollStatement.deleteMany({ where: { teacherId: { in: ids } } });
  await db.teacherPayConfig.deleteMany({ where: { teacherId: { in: ids } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.payment.deleteMany({ where: { OR: [{ studentId: { in: ids } }, { receivedById: { in: ids } }] } }).catch(() => {});
  await db.auditLog.deleteMany({ where: { actorId: { in: ids } } });
  await db.expenseCategory.deleteMany({ where: { isDefault: false, name: { startsWith: "E2E" } } });
  await db.user.deleteMany({ where: { role: "STUDENT", email: { endsWith: "@8btest.invalid" } } });
  await db.group.deleteMany({ where: { name: { startsWith: "8B Test" } } });
  await db.user.deleteMany({ where: { email: { endsWith: "@8btest.invalid" } } });
}

(async () => {
  await cleanup();
  originalCenter = await db.centerProfile.findUnique({ where: { id: "main" } });
  const browser = await chromium.launch();
  const hash = await bcrypt.hash(PW, 10);
  const mkUser = (n, role, name) => db.user.create({ data: { role, fullName: name, nameSearch: name.toLowerCase(), phone: `+99871002000${n}`, email: `u${n}@8btest.invalid`, passwordHash: hash, onboardingCompletedAt: new Date() } });
  const admin = await mkUser(0, "ADMIN", "Alisher Admin8B"), t1 = await mkUser(1, "TEACHER", "Tolib Teacher8B"), t2 = await mkUser(2, "TEACHER", "Other Teacher8B"), s1 = await mkUser(3, "STUDENT", "Aziza Oquvchi8B");
  const g1 = await db.group.create({ data: { name: "8B Test one", level: "A1", capacity: 10, teacherId: t1.id, startDate: new Date(now.getTime() - 120 * 86400000), status: "ACTIVE" } });
  const enr = await db.enrollment.create({ data: { studentId: s1.id, groupId: g1.id } });
  const inv = await db.invoice.create({ data: { enrollmentId: enr.id, studentId: s1.id, groupId: g1.id, periodStart: `${PM}-01`, periodEnd: `${PM}-28`, dueDate: `${PM}-01`, amount: 400000, originalAmount: 400000, paidAmount: 400000 } });
  const pay1 = await db.payment.create({ data: { studentId: s1.id, amount: 400000, method: "CASH", paidAt: new Date(`${PM}-10T10:00:00+05:00`), receivedById: admin.id, receiptNo: 870001 } });
  await db.paymentAllocation.create({ data: { paymentId: pay1.id, invoiceId: inv.id, amount: 400000 } });
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#09c" } }).png().toBuffer();

  try {
    const actx = await mk(browser); const a = await login(actx, admin.phone, "admin");
    const tctx = await mk(browser); const t = await login(tctx, t1.phone, "teacher");

    // =============================================================== P&L baseline (before anything is added)
    await go(a, "/en/admin/accounting");
    const base = { income: num(await T(a, "pnl-income").innerText()), expenses: num(await T(a, "pnl-expenses").innerText()) };
    await go(a, "/en/admin/expenses");
    const baseTotal = num(await T(a, "expense-total-amount").innerText());

    // =============================================================== expenses: add with a receipt, validation, void
    await T(a, "add-expense").first().click();
    await T(a, "e-save").click(); await a.waitForTimeout(500);
    check("an empty expense form shows inline errors and saves nothing", (await db.expense.count({ where: { createdById: admin.id } })) === 0 && /amount|category/i.test(await T(a, "expense-form").innerText()));
    await T(a, "e-amount").fill("250000"); check("amount input shows thousands separators", (await T(a, "e-amount").inputValue()) === "250 000");
    await T(a, "e-category").selectOption({ label: "Rent" }); await T(a, "e-payee").fill("E2E Landlord"); await T(a, "e-note").fill("April rent");
    await T(a, "e-file").setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
    await T(a, "e-save").click(); await a.waitForTimeout(2000);
    const row = a.locator('[data-testid="expense-row"]:visible', { hasText: "E2E Landlord" });
    check("the expense appears in the list with a receipt link", (await row.count()) === 1 && (await row.locator('[data-testid="expense-receipt"]').count()) === 1);
    check("the total grows by the amount", num(await T(a, "expense-total-amount").innerText()) === baseTotal + 250000);
    const e1 = await db.expense.findFirstOrThrow({ where: { payee: "E2E Landlord" } });
    check("receipt stored under expenses/ and served to the admin", !!e1.attachmentPath && /^expenses\/[0-9a-f-]{36}\.png$/.test(e1.attachmentPath) && (await actx.request.get(`${BASE}/api/expenses/${e1.id}/attachment`)).status() === 200);
    check("receipt is NOT served to a teacher, an anonymous visitor or by a guessed storage URL", (await tctx.request.get(`${BASE}/api/expenses/${e1.id}/attachment`)).status() === 403 && (await (await browser.newContext()).request.get(`${BASE}/api/expenses/${e1.id}/attachment`)).status() === 403 && (await actx.request.get(`${BASE}/api/files/${e1.attachmentPath}`)).status() === 404);
    const up = (ctx, name, mime, buf) => ctx.request.post(`${BASE}/api/expenses/upload`, { multipart: { file: { name, mimeType: mime, buffer: buf } } });
    check("an executable renamed to .pdf is refused (magic bytes)", (await up(actx, "x.pdf", "application/pdf", Buffer.from("MZ\x90\x00 not really a pdf at all"))).status() === 400);
    check("a file over 5 MB is refused", (await up(actx, "big.pdf", "application/pdf", Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(5.3 * 1024 * 1024)]))).status() === 413);
    check("a teacher cannot upload a receipt", (await up(tctx, "a.png", "image/png", png)).status() === 403);
    // second expense, voided with a reason
    await T(a, "add-expense").first().click(); await T(a, "e-amount").fill("12345"); await T(a, "e-category").selectOption({ label: "Internet" }); await T(a, "e-payee").fill("E2E Provider");
    await T(a, "e-save").click(); await a.waitForTimeout(1800);
    const row2 = a.locator('[data-testid="expense-row"]:visible', { hasText: "E2E Provider" });
    await row2.locator('[data-testid="void-expense"]').click();
    await T(a, "void-expense-reason-confirm").click(); await a.waitForTimeout(500);
    check("voiding without a reason is refused", (await db.expense.findFirstOrThrow({ where: { payee: "E2E Provider" } })).status === "ACTIVE");
    await T(a, "void-expense-reason-input").fill("Entered twice"); await T(a, "void-expense-reason-confirm").click(); await a.waitForTimeout(1800);
    const v = await db.expense.findFirstOrThrow({ where: { payee: "E2E Provider" } });
    check("a voided expense stays in the list, shows its reason and is excluded from the total", v.status === "VOIDED" && v.voidReason === "Entered twice" && (await row2.getAttribute("data-status")) === "VOIDED" && num(await T(a, "expense-total-amount").innerText()) === baseTotal + 250000);
    check("voiding is audited", (await db.auditLog.count({ where: { action: "expense.void", entityId: v.id } })) === 1);
    await T(a, "toggle-category-chart").click(); await T(a, "category-chart").waitFor({ timeout: 20000 });
    check("the by-category chart loads lazily", (await T(a, "category-chart").count()) === 1);
    await shot(a, "expenses-1440");
    await go(a, "/en/admin/expenses/categories");
    check("default categories are locked and Salaries is marked as system", (await a.locator('[data-testid="category-row"]:visible').count()) >= 10 && (await a.locator('[data-testid="category-row"][data-key="salaries"]').innerText()).toLowerCase().includes("payroll"));
    await T(a, "add-category").click(); await T(a, "c-name").fill("E2E Parking"); await T(a, "c-save").click(); await a.waitForTimeout(1500);
    check("a custom category can be added", (await db.expenseCategory.count({ where: { name: "E2E Parking", isDefault: false } })) === 1);

    // =============================================================== teacher pay settings
    await go(a, `/en/admin/teachers/${t1.id}`);
    await T(a, "cfg-from").fill(`${PM}-01`); await T(a, "cfg-fixed").fill("1000000"); await T(a, "cfg-percent").fill("150"); await T(a, "cfg-save").click(); await a.waitForTimeout(1200);
    check("a percent above 100 is refused", (await db.teacherPayConfig.count({ where: { teacherId: t1.id } })) === 0 && (await T(a, "cfg-error").count()) === 1);
    await T(a, "cfg-percent").fill("10"); await T(a, "cfg-save").click(); await T(a, "cfg-row").first().waitFor({ timeout: 15000 }).catch(() => {});
    const cfg = await db.teacherPayConfig.findFirstOrThrow({ where: { teacherId: t1.id } });
    check("pay settings saved: 10 % entered, 1000 bps stored; history shows it", cfg.percentBps === 1000 && cfg.fixedAmount === 1000000 && (await T(a, "cfg-row").count()) === 1);

    // =============================================================== payroll run
    await go(a, "/en/admin/payroll");
    check("payroll opens on the previous month", (await T(a, "month-picker").inputValue()) === PM);
    await T(a, "calculate-payroll").click(); await a.waitForTimeout(2500);
    const st = await db.payrollStatement.findFirstOrThrow({ where: { teacherId: t1.id, periodMonth: PM } });
    check("calculate creates a DRAFT with fixed + 10 % of the 400 000 collected", st.status === "DRAFT" && st.fixedAmount === 1000000 && st.collectedBase === 400000 && st.percentAmount === 40000 && st.total === 1040000, JSON.stringify({ s: st.status, f: st.fixedAmount, b: st.collectedBase, p: st.percentAmount, t: st.total }));
    await go(a, `/en/admin/payroll/${st.id}`);
    check("statement page shows the breakdown and the per-group line", num(await T(a, "st-total").innerText()) === 1040000 && (await T(a, "st-group-row").count()) === 1);
    // a draft is invisible to the teacher
    check("a draft statement is not on the teacher's My payroll page", (await go(t, "/en/admin/my-payroll"), (await T(t, "my-statement").count()) === 0));
    check("the teacher gets 404 for the draft payslip and a 403 page for the admin statement", (await missing(t, `/en/print/payslip/${st.id}`)) && (await forbiddenPage(t, `/en/admin/payroll/${st.id}`)));
    // bonus and deduction
    await T(a, "add-adjustment").click(); await T(a, "a-amount").fill("100000"); await T(a, "a-reason").fill("E2E bonus"); await T(a, "a-save").click(); await a.waitForTimeout(1500);
    await T(a, "add-adjustment").click(); await T(a, "a-sign").selectOption("-"); await T(a, "a-amount").fill("40000"); await T(a, "a-reason").fill("E2E late arrivals"); await T(a, "a-save").click(); await a.waitForTimeout(1500);
    check("bonus and deduction change the total (1 040 000 + 100 000 − 40 000)", num(await T(a, "st-total").innerText()) === 1100000 && (await T(a, "st-adjustment-list").locator("li").count()) === 2);
    await shot(a, "statement-1440");
    await T(a, "approve-statement").click(); await a.waitForTimeout(1800);
    check("approve freezes the statement and notifies the teacher", (await T(a, "statement-status").getAttribute("data-status")) === "APPROVED" && (await T(a, "add-adjustment").count()) === 0 && (await db.notification.count({ where: { userId: t1.id, type: "PAYROLL_APPROVED" } })) === 1);
    // teacher sees the approved statement, with a per-group breakdown and a payslip
    await go(t, "/en/admin/my-payroll");
    check("the teacher sees the approved statement with the group breakdown", (await T(t, "my-statement").count()) === 1 && num(await T(t, "st-total").first().innerText()) === 1100000 && (await T(t, "st-group-row").count()) === 1);
    await shot(t, "my-payroll-1440");
    await go(t, "/en/admin");
    check("teacher dashboard card shows the statement", (await T(t, "my-payroll-card").count()) === 1 && num(await T(t, "my-payroll-card-total").innerText()) === 1100000);
    await go(t, `/en/print/payslip/${st.id}`);
    check("the teacher's payslip shows the total and the center header", num(await T(t, "ps-total").innerText()) === 1100000 && (await T(t, "print-header").count()) === 1);
    await shot(t, "payslip");
    // another teacher's approved statement is not readable
    const other = await db.payrollStatement.create({ data: { teacherId: t2.id, periodMonth: PM, status: "APPROVED", total: 5000 } });
    check("another teacher's approved statement: payslip is 404", await missing(t, `/en/print/payslip/${other.id}`));
    // mark as paid
    await go(a, `/en/admin/payroll/${st.id}`);
    await T(a, "mark-paid").click(); await T(a, "p-save").click(); await a.waitForTimeout(2200);
    const paid = await db.payrollStatement.findUniqueOrThrow({ where: { id: st.id } });
    const sal = await db.expense.findMany({ where: { payrollStatementId: st.id }, include: { category: true } });
    check("mark as paid: PAID with ONE linked ACTIVE expense in Salaries", paid.status === "PAID" && sal.length === 1 && sal[0].status === "ACTIVE" && sal[0].amount === 1100000 && sal[0].category.key === "salaries" && sal[0].date === today);
    check("the teacher is notified of the payout", (await db.notification.count({ where: { userId: t1.id, type: "PAYROLL_PAID" } })) === 1);
    await go(a, "/en/admin/expenses?q=Tolib");
    check("the Salaries expense appears on the Expenses page (no edit / void buttons: it belongs to payroll)", (await T(a, "expense-row").count()) >= 1 && (await T(a, "expense-row").first().locator('[data-testid="void-expense"]').count()) === 0);
    // P&L updates
    await db.payment.create({ data: { studentId: s1.id, amount: 70000, method: "CARD", paidAt: new Date(), receivedById: admin.id, receiptNo: 870002 } });
    await go(a, "/en/admin/accounting");
    const after = { income: num(await T(a, "pnl-income").innerText()), expenses: num(await T(a, "pnl-expenses").innerText()) };
    check("P&L income grew by the new payment and expenses by the rent + salary (voided one excluded)", after.income === base.income + 70000 && after.expenses === base.expenses + 250000 + 1100000, JSON.stringify({ base, after }));
    check("P&L shows the cash / non-cash split, the category list with Salaries, 12 months and comparison", (await T(a, "pnl-cash").count()) === 1 && (await a.locator('[data-testid="pnl-category-row"][data-key="salaries"]').count()) === 1 && (await T(a, "pnl-month-row").count()) === 12 && (await T(a, "pnl-change").count()) >= 3);
    await T(a, "pnl-chart").waitFor({ timeout: 20000 }); await shot(a, "pnl-1440");
    // exports: scoped, audited
    const exp = async (ctx, u) => ctx.request.get(`${BASE}${u}`);
    const x1 = await exp(actx, `/api/expenses/export?format=xlsx&q=E2E&locale=en`);
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await x1.body());
    check("expenses Excel export: admin only, real numbers, voided shown with status", x1.status() === 200 && /spreadsheetml/.test(x1.headers()["content-type"] ?? "") && wb.worksheets[0].rowCount >= 3 && typeof wb.worksheets[0].getRow(2).getCell(5).value === "number");
    const x2 = await exp(actx, `/api/payroll/export?format=csv&month=${PM}&locale=en`); const csv = await x2.text();
    check("payroll CSV export has the teacher's total", x2.status() === 200 && csv.includes("Tolib Teacher8B") && csv.includes("1100000"));
    const x3 = await exp(actx, `/api/accounting/export?format=csv&month=${cur}&locale=en`);
    check("accounting CSV export works for the admin", x3.status() === 200 && (await x3.text()).includes(cur));
    check("a teacher gets 403 on all three exports", (await exp(tctx, `/api/expenses/export?format=csv`)).status() === 403 && (await exp(tctx, `/api/payroll/export?format=csv&month=${PM}`)).status() === 403 && (await exp(tctx, `/api/accounting/export?format=csv&month=${cur}`)).status() === 403);
    check("exports are audited", (await db.auditLog.count({ where: { actorId: admin.id, action: { in: ["export.expenses", "export.payroll", "export.accounting"] } } })) === 3);
    // void the payout
    await go(a, `/en/admin/payroll/${st.id}`);
    await T(a, "void-payout").click(); await T(a, "void-payout-reason-input").fill("Paid to the wrong account"); await T(a, "void-payout-reason-confirm").click(); await a.waitForTimeout(2200);
    const back = await db.payrollStatement.findUniqueOrThrow({ where: { id: st.id } });
    check("voiding the payout returns the statement to APPROVED and voids the linked expense", back.status === "APPROVED" && (await db.expense.count({ where: { payee: "Tolib Teacher8B", status: "VOIDED", amount: 1100000 } })) === 1 && (await db.expense.count({ where: { payee: "Tolib Teacher8B", status: "ACTIVE" } })) === 0);

    // =============================================================== teacher is locked out of accounting
    check("teacher: 403 page for Expenses, Payroll, Accounting and Categories", (await forbiddenPage(t, "/en/admin/expenses")) && (await forbiddenPage(t, "/en/admin/payroll")) && (await forbiddenPage(t, "/en/admin/accounting")) && (await forbiddenPage(t, "/en/admin/expenses/categories")));
    check("teacher: 404 for the accounting print page", await missing(t, `/en/print/accounting?month=${cur}`));
    await go(t, "/en/admin/reports?tab=attendance");
    check("teacher has no accounting links in the navigation", (await t.locator('nav a[href$="/admin/expenses"], nav a[href$="/admin/accounting"], nav a[href$="/admin/payroll"]').count()) === 0 && (await t.locator('nav a[href$="/admin/my-payroll"]').count()) >= 1);
    await go(a, "/en/admin/reports?tab=finance");
    check("Reports → Finance links to the accounting summary", (await T(a, "accounting-link").count()) === 1);
    await go(a, "/en/admin");
    check("Needs attention shows payroll statements waiting for approval", (await a.locator('[data-testid="attention-payrollApproval"]').count()) === 1);

    // =============================================================== landing: center name updates after saving (cache revalidation)
    const anon = await mk(browser); const ap = await anon.newPage(); watch(ap, "anon");
    await go(ap, "/en");
    const nameBefore = (await ap.locator('[data-testid="brand-name"]').first().innerText()).trim();
    await go(a, "/en/admin/settings/center");
    await T(a, "c-name").fill(CENTER); await T(a, "center-save").click(); await a.waitForTimeout(2500);
    await go(ap, "/en");
    check("landing: the new center name appears right after saving (tagged cache revalidated)", (await ap.locator('[data-testid="brand-name"]').first().innerText()).trim() === CENTER && (await ap.title()).includes(CENTER));
    await go(a, "/en/admin/settings/center"); await T(a, "c-name").fill(nameBefore); await T(a, "center-save").click(); await a.waitForTimeout(2500);
    await go(ap, "/en");
    check("landing: restoring the name shows it again", (await ap.locator('[data-testid="brand-name"]').first().innerText()).trim() === nameBefore);
    if (!originalCenter) await db.centerProfile.deleteMany({}); // the profile did not exist before this run; the defaults give the same name
    await shot(ap, "landing-1440");

    // =============================================================== languages and mobile
    const m = await reuse(browser, actx, 390, "light");
    for (const p of ["/uz/admin/expenses", "/ru/admin/expenses/categories", `/uz/admin/payroll?month=${PM}`, `/ru/admin/payroll/${st.id}`, "/uz/admin/accounting", `/ru/print/accounting?month=${cur}`, `/uz/print/payslip/${st.id}`]) {
      await go(m, p);
      const txt = await m.locator("body").innerText();
      const ov = await m.evaluate(() => { const r = document.querySelector("[data-scroll-root]"); return r ? r.scrollWidth - r.clientWidth : 0; });
      check(`${p} at 390 px: no raw keys, no horizontal overflow`, !RAW_KEYS.test(txt) && ov <= 1, `${txt.match(RAW_KEYS)?.[0] ?? ""} overflow=${ov}`);
    }
    await go(m, "/uz/admin/accounting"); await T(m, "pnl-chart").waitFor({ timeout: 20000 }).catch(() => {}); await shot(m, "pnl-uz-390");
    const tm = await reuse(browser, tctx, 390, "dark"); await go(tm, "/en/admin/my-payroll"); await shot(tm, "my-payroll-dark-390");
    const ru = await reuse(browser, actx, 1440, "light"); await go(ru, "/ru/admin/accounting");
    check("RU accounting page is translated", /Бухгалтерская сводка/.test(await ru.locator("body").innerText()));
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
